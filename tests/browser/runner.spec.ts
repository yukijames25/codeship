import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { LOOP_MAX_MS, RUN_TIMEOUT_MS } from "../../src/config/limits";
import { buildSrcdoc, RUN_RESULT_MESSAGE, type RunResult } from "../../src/lib/runner/srcdoc";

type Files = { html: string; css: string; js: string };
const files = (p: Partial<Files>): Files => ({ html: "", css: "", js: "", ...p });

const ORIGIN = "http://codeship.test";

/** 親ページ（実際のオリジンを持つので Cookie が使える）を開く */
async function openParent(page: Page) {
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><html><head><title>parent</title></head><body><div id=box></div></body></html>",
    }),
  );
  await page.goto(`${ORIGIN}/`);
}

/** buildSrcdoc の出力を sandbox="allow-scripts" の iframe で動かし、postMessage の結果を待つ */
async function runInPage(page: Page, f: Files, runId = "test-run") {
  const srcdoc = buildSrcdoc(f, runId);
  return page.evaluate(
    ({ srcdoc, runId, type, timeoutMs }) =>
      new Promise<RunResult & { elapsedMs: number }>((resolve) => {
        const started = performance.now();
        const iframe = document.createElement("iframe");
        iframe.setAttribute("sandbox", "allow-scripts");
        iframe.srcdoc = srcdoc;
        const done = (r: Omit<RunResult, "timedOut">, timedOut: boolean) => {
          window.removeEventListener("message", onMessage);
          clearTimeout(timer);
          iframe.remove();
          resolve({ ...r, timedOut, elapsedMs: performance.now() - started });
        };
        const onMessage = (e: MessageEvent) => {
          if (e.source !== iframe.contentWindow) return;
          if (!e.data || e.data.type !== type || e.data.runId !== runId) return;
          done(e.data, false);
        };
        const timer = setTimeout(() => done({ logs: [], errors: [], bodyText: "" }, true), timeoutMs);
        window.addEventListener("message", onMessage);
        document.getElementById("box")!.appendChild(iframe);
      }),
    { srcdoc, runId, type: RUN_RESULT_MESSAGE, timeoutMs: RUN_TIMEOUT_MS },
  );
}

test.beforeEach(async ({ page }) => {
  await openParent(page);
});

test("console.log の出力を行ごとに返す", async ({ page }) => {
  const r = await runInPage(page, files({ js: "for (let i = 1; i <= 3; i++) { console.log(i); }" }));
  expect(r.timedOut).toBe(false);
  expect(r.logs).toEqual(["1", "2", "3"]);
  expect(r.errors).toEqual([]);
});

test("console.log の複数引数・オブジェクト・循環参照", async ({ page }) => {
  const r = await runInPage(
    page,
    files({
      js: 'console.log("a", 1, {x: [1, "b"]}); const o = {}; o.self = o; console.log(o); console.info("i"); console.error("bad");',
    }),
  );
  expect(r.logs[0]).toBe('a 1 {"x":[1,"b"]}');
  expect(r.logs[1]).toBe("[object Object]");
  expect(r.logs[2]).toBe("i");
  expect(r.errors).toEqual(["bad"]);
});

test("描画後の本文を返す", async ({ page }) => {
  const r = await runInPage(page, files({ html: "<p>やあ</p>" }));
  expect(r.timedOut).toBe(false);
  expect(r.bodyText).toBe("やあ");
});

test("JS で書き換えた本文も返す", async ({ page }) => {
  const r = await runInPage(
    page,
    files({ html: '<p id="m">前</p>', js: 'document.getElementById("m").textContent = "後";' }),
  );
  expect(r.bodyText).toBe("後");
});

test("例外を errors に入れる", async ({ page }) => {
  const r = await runInPage(page, files({ js: "undefinedFn()" }));
  expect(r.timedOut).toBe(false);
  expect(r.errors[0]).toContain("undefinedFn");
  expect(r.errors[0]).toMatch(/^ReferenceError: /);
});

test("Promise の未処理の拒否も errors に入れる", async ({ page }) => {
  const r = await runInPage(page, files({ js: 'Promise.reject(new TypeError("nope"));' }));
  expect(r.errors).toContain("TypeError: nope");
});

test("無限ループは CODESHIP_LOOP_LIMIT で止まり、親は固まらない", async ({ page }) => {
  const started = Date.now();
  const resultPromise = runInPage(page, files({ js: "while(true){}" }));
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
  const r = await resultPromise;
  expect(r.timedOut).toBe(false);
  expect(r.errors).toContain("CODESHIP_LOOP_LIMIT");
  expect(r.elapsedMs).toBeLessThan(RUN_TIMEOUT_MS);
  expect(Date.now() - started).toBeLessThan(RUN_TIMEOUT_MS + 1000);
});

const HEAVY_LOOP_JS =
  "const a = new Array(1e6).fill(1); let n = 0; while (true) { a.map((x) => x + 1); n++; }";

/** 子が重いループを回している間（LOOP_MAX_MS 近く）に、親がすぐ応答するかを測る */
async function expectParentResponsiveWhileChildBusy(page: Page, resultPromise: Promise<unknown>) {
  let settled = false;
  void resultPromise.then(() => (settled = true));
  // 子のループが始まるまで少し待つ（ループは LOOP_MAX_MS 続く）
  await page.waitForTimeout(500);
  const t0 = Date.now();
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
  const took = Date.now() - t0;
  expect(settled).toBe(false); // まだ子はループ中
  expect(took).toBeLessThan(LOOP_MAX_MS / 4);
}

test("反復回数が少なくても時間の上限で止まる", async ({ page }) => {
  // 1回あたりが重い（ループ文を使わない配列処理）ので、回数の上限より先に LOOP_MAX_MS を超える
  const r = await runInPage(page, files({ js: HEAVY_LOOP_JS }));
  expect(r.timedOut).toBe(false);
  expect(r.errors).toEqual(["CODESHIP_LOOP_LIMIT"]);
  expect(r.elapsedMs).toBeGreaterThanOrEqual(LOOP_MAX_MS);
  expect(r.elapsedMs).toBeLessThan(RUN_TIMEOUT_MS);
});

// 既知の制約: この環境の Chromium は srcdoc の sandbox iframe を親と同じレンダラープロセス
// （同じメインスレッド）で動かす。子が JS を回している間は親も応答しない（実測で約 1.5 秒待たされた。
// --enable-features=IsolateSandboxedIframes を付けても同じ）。ガード入りのループは LOOP_MAX_MS で
// 止まるので親の固まりもそこまでで済むが、「子のループ中も親が応答する」は成り立たない。
// 期待どおり失敗することを test.fail で記録しておく（プロセスが分かれたらこのテストが知らせる）。
test.fail("子が重いループを回している間も親はすぐ応答する（現状は同じプロセスのため失敗する）", async ({ page }) => {
  const resultPromise = runInPage(page, files({ js: HEAVY_LOOP_JS }));
  await expectParentResponsiveWhileChildBusy(page, resultPromise);
  await resultPromise;
});

// 同じ理由で、ガードの入らない HTML 内の <script> の無限ループは親のページごと固める
// （親のタイマーも動かないので timedOut にもならない）。30 秒以上固まるので実行はしない。
test.fixme("HTML 内の（ガードの入らない）無限ループは時間切れになり、親は固まらない", async ({ page }) => {
  const started = Date.now();
  const resultPromise = runInPage(page, files({ html: "<p>x</p><script>while (true) {}</script>" }));
  await expectParentResponsiveWhileChildBusy(page, resultPromise);
  const r = await resultPromise;
  expect(r.timedOut).toBe(true);
  expect(Date.now() - started).toBeLessThan(RUN_TIMEOUT_MS + 1000);
});

test("ループの上限は1つのタスクごと: 300×300 は通り、1つのループで 200,000 回は止まる", async ({ page }) => {
  const ok = await runInPage(
    page,
    files({
      js: "let n = 0; for (let i = 0; i < 300; i++) { for (let j = 0; j < 300; j++) { n++; } } console.log(n);",
    }),
  );
  expect(ok.errors).toEqual([]);
  expect(ok.logs).toEqual(["90000"]);

  const ng = await runInPage(page, files({ js: "let n = 0; for (let i = 0; i < 200000; i++) { n++; } console.log(n);" }));
  expect(ng.errors).toEqual(["CODESHIP_LOOP_LIMIT"]);
  expect(ng.logs).toEqual([]);
});

test("別々のタスクではループの回数を数え直す", async ({ page }) => {
  // 同じループ（番号 0）を 3 つのタイマーで 60,000 回ずつ回す。合計 180,000 回でも止まらない。
  // 数え直しは setTimeout(0) なので、同じ時刻に並んだタイマー同士は1つの枠を分け合う。ここでは時刻をずらす。
  const r = await runInPage(
    page,
    files({
      js: "function work(){ let n = 0; for (let i = 0; i < 60000; i++) { n++; } console.log(n); } setTimeout(work, 0); setTimeout(work, 20); setTimeout(work, 40);",
    }),
  );
  expect(r.errors).toEqual([]);
  expect(r.logs).toEqual(["60000", "60000", "60000"]);
});

test("2.5 秒後のクリックで動くループも止まらない", async ({ page }) => {
  const srcdoc = buildSrcdoc(
    files({
      html: '<button id="b">押す</button>',
      js: `
        let total = 0;
        for (let i = 0; i < 3; i++) { total += i; }
        document.getElementById("b").addEventListener("click", () => {
          try {
            let s = 0;
            for (let i = 0; i < 10; i++) { s += i; }
            parent.postMessage({ probe: "click", s }, "*");
          } catch (e) {
            parent.postMessage({ probe: "click", error: String(e) }, "*");
          }
        });`,
    }),
    "click-run",
  );
  await page.evaluate((srcdoc) => {
    const w = window as unknown as { probes: unknown[] };
    w.probes = [];
    window.addEventListener("message", (e) => {
      if (e.data && e.data.probe) w.probes.push(e.data);
    });
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.srcdoc = srcdoc;
    document.getElementById("box")!.appendChild(iframe);
  }, srcdoc);
  await page.waitForTimeout(2500);
  await page.frameLocator("#box iframe").locator("#b").click();
  await page.waitForFunction(() => (window as unknown as { probes: unknown[] }).probes.length > 0);
  const probes = await page.evaluate(() => (window as unknown as { probes: unknown[] }).probes);
  expect(probes).toEqual([{ probe: "click", s: 45 }]);
});

test("文字列中の <!--<script> で学習者の JS が壊れない", async ({ page }) => {
  const r = await runInPage(page, files({ js: 'var s = "<!--<script>"; console.log("ran")' }));
  expect(r.timedOut).toBe(false);
  expect(r.logs).toEqual(["ran"]);
  expect(r.errors).toEqual([]);
});

test("文字列中の </script> で学習者の JS が壊れない", async ({ page }) => {
  const r = await runInPage(page, files({ js: 'var s = "</script><script>console.log(1)</script>"; console.log(s.length)' }));
  expect(r.logs).toEqual(["40"]);
  expect(r.errors).toEqual([]);
});

test('"use strict" が効く', async ({ page }) => {
  const r = await runInPage(
    page,
    files({ js: '"use strict";\nfor (let i = 0; i < 1; i++) {}\ntry { undeclared = 1; console.log("sloppy") } catch (e) { console.log(e.name) }' }),
  );
  expect(r.logs).toEqual(["ReferenceError"]);
});

test("読み込みの遅い画像があっても結果が返る（load を待たない）", async ({ page }) => {
  await page.route(`${ORIGIN}/slow.png`, async (route) => {
    await new Promise((res) => setTimeout(res, RUN_TIMEOUT_MS + 2000));
    await route.abort().catch(() => {});
  });
  const r = await runInPage(page, files({ html: `<p>本文</p><img src="${ORIGIN}/slow.png">` }));
  expect(r.timedOut).toBe(false);
  expect(r.bodyText).toBe("本文");
});

test("try/catch で囲んでも外側のループは止まる（ガードは一度止まったら止まり続ける）", async ({ page }) => {
  const r = await runInPage(
    page,
    files({
      js: "let n = 0; while (true) { try { for (;;) {} } catch (e) { n++; } } ",
    }),
  );
  expect(r.timedOut).toBe(false);
  expect(r.errors.filter((e) => e === "CODESHIP_LOOP_LIMIT")).toHaveLength(1);
});

test("学習者コードはガード関数を上書きできない", async ({ page }) => {
  const r = await runInPage(
    page,
    files({ js: "try { window.__codeshipLoopGuard = function(){}; } catch (e) {} while(true){}" }),
  );
  expect(r.timedOut).toBe(false);
  expect(r.errors).toContain("CODESHIP_LOOP_LIMIT");
});

test("学習者コードは親の document と Cookie に触れない", async ({ page }) => {
  await page.evaluate(() => {
    document.cookie = "secret=1";
  });
  expect(await page.evaluate(() => document.cookie)).toBe("secret=1");
  const r = await runInPage(
    page,
    files({
      js: 'try{ parent.document.title; console.log("leak") }catch(e){ console.log("blocked") }; console.log(document.cookie)',
    }),
  );
  expect(r.timedOut).toBe(false);
  expect(r.logs).toEqual(["blocked", ""]);

  // 本来の document.cookie（Document.prototype の getter）は sandbox の中では例外になる。
  // 空文字に見えるのは srcdoc 側の置き換えのおかげで、親の Cookie はどちらにしても読めない。
  const native = await runInPage(
    page,
    files({
      js: 'try { Object.getOwnPropertyDescriptor(Document.prototype, "cookie").get.call(document); console.log("readable") } catch (e) { console.log(e.name) }',
    }),
  );
  expect(native.logs).toEqual(["SecurityError"]);
});

test("構文エラーの行番号は学習者の JS の行で数える", async ({ page }) => {
  const r = await runInPage(page, files({ html: "<p>a</p>\n<p>b</p>\n", js: "let a = 1;\nlet b = 2;\nlet = ;" }));
  expect(r.errors[0]).toMatch(/^SyntaxError: .+ \(3行目\)$/);
});

test("構文エラーでも結果が返る", async ({ page }) => {
  const r = await runInPage(page, files({ js: "for(" }));
  expect(r.timedOut).toBe(false);
  expect(r.errors.length).toBeGreaterThan(0);
  expect(r.errors[0]).toMatch(/^SyntaxError: .+ \(1行目\)$/);
});

test("大量の出力は件数と長さが切り詰められる", async ({ page }) => {
  const r = await runInPage(
    page,
    files({ js: 'for (let i = 0; i < 500; i++) console.log("x".repeat(5000));' }),
  );
  expect(r.logs).toHaveLength(200);
  expect(r.logs[0]).toHaveLength(1000);
});

// ---- runInIframe 本体（esbuild でブラウザ用に束ねて読み込む） ----

let bundle: string | undefined;
async function loadRunner(page: Page) {
  if (!bundle) {
    const out = await build({
      entryPoints: [fileURLToPath(new URL("../../src/lib/runner/run-in-iframe.ts", import.meta.url))],
      bundle: true,
      write: false,
      format: "iife",
      globalName: "CodeshipRunner",
      platform: "browser",
    });
    bundle = out.outputFiles[0].text;
  }
  await page.addScriptTag({ content: bundle });
}

test.describe("runInIframe", () => {
  test.beforeEach(async ({ page }) => {
    await loadRunner(page);
  });

  test("結果を返し、iframe は allow-scripts のみ", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      const run = window.CodeshipRunner.runInIframe(box, { html: "<p>hi</p>", css: "", js: 'console.log("ok")' });
      const sandbox = box.querySelector("iframe")!.getAttribute("sandbox");
      return { sandbox, iframes: box.children.length, result: await run.result };
    });
    expect(r.sandbox).toBe("allow-scripts");
    expect(r.iframes).toBe(1);
    expect(r.result).toEqual({ logs: ["ok"], errors: [], bodyText: "hi", timedOut: false });
  });

  test("時間切れなら iframe を消して timedOut: true", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      const run = window.CodeshipRunner.runInIframe(box, { html: "", css: "", js: "" }, { timeoutMs: 50 });
      const result = await run.result;
      return { result, iframes: box.querySelectorAll("iframe").length };
    });
    expect(r.result).toEqual({ logs: [], errors: [], bodyText: "", timedOut: true });
    expect(r.iframes).toBe(0);
  });

  test("stop() で iframe を消して timedOut: true", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      const run = window.CodeshipRunner.runInIframe(box, { html: "", css: "", js: 'console.log("x")' });
      run.stop();
      const result = await run.result;
      return { result, iframes: box.querySelectorAll("iframe").length };
    });
    expect(r.result.timedOut).toBe(true);
    expect(r.iframes).toBe(0);
  });

  test("2回目の実行は前の実行の結果を受け取らない", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      const R = window.CodeshipRunner;
      const first = R.runInIframe(box, { html: "", css: "", js: 'console.log("first")' });
      const second = R.runInIframe(box, { html: "", css: "", js: 'console.log("second")' });
      const [a, b] = await Promise.all([first.result, second.result]);
      return { a, b, iframes: box.querySelectorAll("iframe").length };
    });
    expect(r.a.timedOut).toBe(true);
    expect(r.b.logs).toEqual(["second"]);
    expect(r.b.timedOut).toBe(false);
    expect(r.iframes).toBe(1);
  });
});
