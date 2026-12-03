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
  // 子がループしている間も親ページは応答する
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
  const r = await resultPromise;
  expect(r.timedOut).toBe(false);
  expect(r.errors).toContain("CODESHIP_LOOP_LIMIT");
  expect(r.elapsedMs).toBeLessThan(RUN_TIMEOUT_MS);
  expect(Date.now() - started).toBeLessThan(RUN_TIMEOUT_MS + 1000);
});

test("反復回数が少なくても時間の上限で止まる", async ({ page }) => {
  // 1回あたりが重い（ループ文を使わない配列処理）ので、回数の上限より先に LOOP_MAX_MS を超える
  const r = await runInPage(
    page,
    files({ js: "const a = new Array(1e6).fill(1); let n = 0; while (true) { a.map((x) => x + 1); n++; }" }),
  );
  expect(r.timedOut).toBe(false);
  expect(r.errors).toEqual(["CODESHIP_LOOP_LIMIT"]);
  expect(r.elapsedMs).toBeGreaterThanOrEqual(LOOP_MAX_MS);
  expect(r.elapsedMs).toBeLessThan(RUN_TIMEOUT_MS);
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
