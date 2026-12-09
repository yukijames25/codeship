import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { LOOP_MAX_MS, RUN_TIMEOUT_MS } from "../../src/config/limits";
import type { DomProbes } from "../../src/lib/runner/dom";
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
async function runInPage(page: Page, f: Files, runId = "test-run", probes: DomProbes | null = null) {
  const srcdoc = buildSrcdoc(f, runId, probes);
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

/** srcdoc の iframe を置いたままにし、子からの { probe } メッセージを window.probes に集める */
async function mountWithProbes(page: Page, srcdoc: string) {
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
}

test("反復回数が少なくても時間の上限で止まる", async ({ page }) => {
  // 1回あたりが重い（ループ文を使わない配列処理）ので、回数の上限より先に LOOP_MAX_MS を超える
  const r = await runInPage(page, files({ js: HEAVY_LOOP_JS }));
  expect(r.timedOut).toBe(false);
  expect(r.errors).toEqual(["CODESHIP_LOOP_LIMIT"]);
  expect(r.elapsedMs).toBeGreaterThanOrEqual(LOOP_MAX_MS);
  expect(r.elapsedMs).toBeLessThan(RUN_TIMEOUT_MS);
});

// この環境の Chromium は srcdoc の sandbox iframe を親と同じレンダラープロセス（同じメインスレッド）で
// 動かすので、子がループしている間は親も待たされる（実測で約 1.5 秒）。ガードがあるので待たされるのは
// LOOP_MAX_MS までで、その後は親が応答し、結果も届く。これが守れる約束。
async function expectParentRecovers(page: Page, startedAt: number) {
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
  expect(Date.now() - startedAt).toBeLessThan(LOOP_MAX_MS + 1000);
}

test("重い無限ループでも親は LOOP_MAX_MS ほどで応答を取り戻し、結果も届く", async ({ page }) => {
  const resultPromise = runInPage(page, files({ js: HEAVY_LOOP_JS }));
  await page.waitForTimeout(300); // 子のループが始まるのを待つ
  await expectParentRecovers(page, Date.now() - 300);
  const r = await resultPromise;
  expect(r.timedOut).toBe(false);
  expect(r.errors).toEqual(["CODESHIP_LOOP_LIMIT"]);
});

test("HTML 内の <script> の無限ループも CODESHIP_LOOP_LIMIT で止まる", async ({ page }) => {
  const started = Date.now();
  const r = await runInPage(page, files({ html: "<p>x</p><script>while(true){}</script>" }));
  await expectParentRecovers(page, started);
  expect(r.timedOut).toBe(false);
  expect(r.errors).toEqual(["CODESHIP_LOOP_LIMIT"]);
  expect(r.bodyText).toBe("x");
});

test("HTML 内の <script> がループ上限で止まっても、JS 欄のコードは動く", async ({ page }) => {
  const r = await runInPage(page, files({ html: "<p>x</p><script>while(true){}</script>", js: 'console.log("main ran")' }));
  expect(r.timedOut).toBe(false);
  expect(r.logs).toContain("main ran");
  expect(r.errors.filter((e) => e === "CODESHIP_LOOP_LIMIT")).toHaveLength(1);
});

test("HTML 内の <script> の重い無限ループでも親は応答を取り戻す", async ({ page }) => {
  const started = Date.now();
  const r = await runInPage(page, files({ html: `<script>${HEAVY_LOOP_JS}</script>` }));
  await expectParentRecovers(page, started);
  expect(r.timedOut).toBe(false);
  expect(r.errors).toEqual(["CODESHIP_LOOP_LIMIT"]);
});

test("onclick 属性の無限ループも止まり、結果に入る", async ({ page }) => {
  const r = await runInPage(
    page,
    files({
      html: '<button id="b" onclick="while(true){}">押す</button>',
      js: 'document.getElementById("b").click(); console.log("after");',
    }),
  );
  expect(r.timedOut).toBe(false);
  expect(r.errors).toEqual(["CODESHIP_LOOP_LIMIT"]);
  expect(r.logs).toEqual(["after"]);
});

test("読み込み後に実際にクリックした onclick の重い無限ループも止まり、親は応答を取り戻す", async ({ page }) => {
  const srcdoc = buildSrcdoc(
    files({
      html:
        "<button id=\"b\" onclick=\"try { const a = new Array(1e6).fill(1); while (true) { a.map((x) => x + 1); } }" +
        " catch (e) { parent.postMessage({ probe: e.message }, '*'); }\">押す</button>",
    }),
    "onclick-run",
  );
  await mountWithProbes(page, srcdoc);
  await page.waitForTimeout(500);
  const started = Date.now();
  await page.frameLocator("#box iframe").locator("#b").click();
  await expectParentRecovers(page, started);
  await page.waitForFunction(() => (window as unknown as { probes: unknown[] }).probes.length > 0);
  expect(await page.evaluate(() => (window as unknown as { probes: unknown[] }).probes)).toEqual([
    { probe: "CODESHIP_LOOP_LIMIT" },
  ]);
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
  await mountWithProbes(page, srcdoc);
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

// ---- ブラウザが読んだ HTML と CSS の事実（dom） ----

test.describe("dom", () => {
  /** css を1つの（セレクタ, プロパティ）で調べ、その値を返す */
  async function cssValue(page: Page, f: Partial<Files>, selector: string | null, property: string) {
    const r = await runInPage(page, files(f), "test-run", { selectors: [], css: [{ selector, property }] });
    expect(r.timedOut).toBe(false);
    expect(r.dom?.cssDecls).toHaveLength(1);
    return r.dom!.cssDecls[0].value;
  }
  async function count(page: Page, html: string, selector: string) {
    const r = await runInPage(page, files({ html }), "test-run", { selectors: [selector], css: [] });
    expect(r.timedOut).toBe(false);
    return r.dom?.selectorCounts.find((c) => c.selector === selector)?.count;
  }

  for (const [css, selector, property] of [
    ["h1 { color: rad; }", "h1", "color"],
    ["p { background-color: 黄色; }", "p", "background-color"],
    ["p { padding: 10; }", "p", "padding"],
    ["h1 { color:\u3000red; }", "h1", "color"],
  ] as const) {
    test(`ブラウザが捨てる値は "": ${css}`, async ({ page }) => {
      expect(await cssValue(page, { css }, selector, property)).toBe("");
    });
  }

  test("宣言のあとの全角の空白は値を壊さない（B2）", async ({ page }) => {
    expect(await cssValue(page, { css: "h1 { color: red;\u3000}" }, "h1", "color")).toBe("red");
  });

  test("最後の } が無くても規則は受け入れられる", async ({ page }) => {
    expect(await cssValue(page, { css: "h1 { color: red;" }, "h1", "color")).toBe("red");
  });

  test("} が足りずに入れ子になった規則は、一番外側の規則に数えない", async ({ page }) => {
    expect(await cssValue(page, { css: "h1 { color: red; p { padding: 10px; }" }, "p", "padding")).toBe("");
  });

  test("カンマで区切ったセレクタの一覧は分けて照合する", async ({ page }) => {
    expect(await cssValue(page, { css: "h1, p { color: red; }" }, "p", "color")).toBe("red");
  });

  test("セレクタの大文字・小文字は区別しない（C3）", async ({ page }) => {
    expect(await cssValue(page, { css: "H1 { color: red; }" }, "h1", "color")).toBe("red");
  });

  test("セレクタの中の全角の空白は削らない", async ({ page }) => {
    expect(await cssValue(page, { css: "h1\u3000{ color: red; }" }, "h1", "color")).toBe("");
  });

  test("padding: 0 は正しい値として残る", async ({ page }) => {
    expect(await cssValue(page, { css: "p { padding: 0; }" }, "p", "padding")).toBe("0px");
  });

  test("background の一括指定は background-color にも値を入れる", async ({ page }) => {
    expect(await cssValue(page, { css: "p { background: lightyellow; }" }, "p", "background-color")).not.toBe("");
  });

  test("selector が null なら、どの一番外側の規則でもよい（最後の値）", async ({ page }) => {
    expect(await cssValue(page, { css: "h1 { color: red; } p { color: blue; } p { margin: 0; }" }, null, "color")).toBe("blue");
  });

  test("タグ名の中の全角の空白で、要素は h1 にならない", async ({ page }) => {
    expect(await count(page, "<h1\u3000>a</h1>", "h1")).toBe(0);
  });

  test("閉じていない h1 の中の p は h1 p として数える", async ({ page }) => {
    expect(await count(page, "<h1>a<p>b", "h1 p")).toBe(1);
  });

  test("probe の ul>li は、ブラウザが ul > li と書く CSS の規則に当たる", async ({ page }) => {
    expect(await count(page, "<ul><li>a</li><li>b</li></ul>", "ul>li")).toBe(2);
    expect(await cssValue(page, { css: "ul>li { color: red; }" }, "ul>li", "color")).toBe("red");
    expect(await cssValue(page, { css: "UL  >  LI { color: red; }" }, "ul > li", "color")).toBe("red");
  });

  test("HTML が収集用の style と script を飲み込んでも結果は返り、CSS の値はすべて \"\"", async ({ page }) => {
    const r = await runInPage(page, files({ html: "<h1>a</h1><textarea>", css: "h1 { color: red; }", js: 'console.log("js")' }), "test-run", {
      selectors: ["h1", "textarea"],
      css: [
        { selector: "h1", property: "color" },
        { selector: null, property: "color" },
      ],
    });
    expect(r.timedOut).toBe(false);
    expect(r.dom).toEqual({
      selectorCounts: [
        { selector: "h1", count: 1 },
        { selector: "textarea", count: 1 },
      ],
      cssDecls: [
        { selector: "h1", property: "color", value: "" },
        { selector: null, property: "color", value: "" },
      ],
    });
  });

  test("学習者のコードが DOM の API を書き換えても、事実は正しい", async ({ page }) => {
    const probes: DomProbes = { selectors: ["h1"], css: [{ selector: "h1", property: "color" }] };
    const html =
      "<script>document.querySelectorAll=()=>[];String.prototype.split=()=>[]</script><h1>a</h1>";
    const expected = { selectorCounts: [{ selector: "h1", count: 1 }], cssDecls: [{ selector: "h1", property: "color", value: "red" }] };
    const r = await runInPage(page, files({ html, css: "h1{color:red}" }), "test-run", probes);
    expect(r.dom).toEqual(expected);
    const removed = await runInPage(
      page,
      files({ html: "<h1>a</h1>", css: "h1{color:red}", js: 'document.querySelector("style").remove(); document.body.append(document.createElement("h1"));' }),
      "test-run",
      probes,
    );
    expect(removed.errors).toEqual([]);
    expect(removed.dom).toEqual(expected);
  });

  test("querySelectorAll が例外を出すセレクタは selectorCounts に入れない", async ({ page }) => {
    const r = await runInPage(page, files({ html: "<h1>a</h1>" }), "test-run", { selectors: ["h1[", "h1"], css: [] });
    expect(r.dom?.selectorCounts).toEqual([{ selector: "h1", count: 1 }]);
  });

  test("probes が無ければ dom を送らない", async ({ page }) => {
    const r = await runInPage(page, files({ html: "<h1>a</h1>", css: "h1{color:red}" }));
    expect(r.timedOut).toBe(false);
    expect("dom" in r).toBe(false);
  });
});

// ---- runInIframe 本体（esbuild でブラウザ用に束ねて読み込む） ----

let bundle: string | undefined;
async function loadRunner(page: Page) {
  if (!bundle) {
    const out = await build({
      // runInIframe・runForSubmission（run-submission.ts）と runWithSteps を1つのグローバルに入れる
      stdin: {
        contents: 'export * from "./run-submission"; export { runWithSteps } from "./run-steps";',
        resolveDir: fileURLToPath(new URL("../../src/lib/runner/", import.meta.url)),
        loader: "ts",
      },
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

  test("probes を渡すと結果に dom が入り、渡さなければ dom の項目は無い", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      const f = { html: "<h1>a</h1>", css: "h1 { color: red; }", js: "" };
      const probes = { selectors: ["h1"], css: [{ selector: "h1", property: "color" }] };
      // @ts-expect-error バンドルが定義するグローバル
      const withProbes = await window.CodeshipRunner.runInIframe(box, f, { probes }).result;
      // @ts-expect-error バンドルが定義するグローバル
      const without = await window.CodeshipRunner.runInIframe(box, f).result;
      return { withProbes, withoutHasDom: "dom" in without, sandbox: box.querySelector("iframe")!.getAttribute("sandbox") };
    });
    expect(r.withProbes.dom).toEqual({
      selectorCounts: [{ selector: "h1", count: 1 }],
      cssDecls: [{ selector: "h1", property: "color", value: "red" }],
    });
    expect(r.withoutHasDom).toBe(false);
    expect(r.sandbox).toBe("allow-scripts");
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

test.describe("CSS のセレクタの大文字と小文字", () => {
  const HTML = '<div class="row" id="main"><input type="number"></div><ul><li>a</li></ul><h1>x</h1>';
  for (const [css, selector, property, expected] of [
    [".Row { display: flex; }", ".row", "display", ""],
    ["#Main { color: red; }", "#main", "color", ""],
    ["H1 { color: red; }", "h1", "color", "red"],
    ["DIV.row { color: red; }", "div.row", "color", "red"],
    ['INPUT[TYPE="number"] { color: red; }', 'input[type="number"]', "color", "red"],
    ["LI:First-Child { color: red; }", "li:first-child", "color", "red"],
    [".row { display: flex; }", ".row", "display", "flex"],
  ] as const) {
    test(`${css} → ${selector} の ${property} は "${expected}"`, async ({ page }) => {
      const r = await runInPage(page, files({ html: HTML, css }), "t", { selectors: [], css: [{ selector, property }] });
      expect(r.timedOut).toBe(false);
      expect(r.dom?.cssDecls[0].value).toBe(expected);
    });
  }
});

test.describe("localStorage の代わり", () => {
  test.beforeEach(async ({ page }) => {
    await loadRunner(page);
  });

  type Stored = Record<string, string>;

  /** runInIframe で動かし、最初の結果と onStorage の呼び出しと storage() を返す */
  async function runWithStorage(page: Page, js: string, storage?: Stored) {
    return page.evaluate(
      async ({ js, storage }) => {
        const box = document.getElementById("box")!;
        const calls: Stored[] = [];
        // @ts-expect-error バンドルが定義するグローバル
        const run = window.CodeshipRunner.runInIframe(
          box,
          { html: "", css: "", js },
          { storage, onStorage: (items: Stored) => calls.push(items) },
        );
        const result = await run.result;
        const sandbox = box.querySelector("iframe")?.getAttribute("sandbox") ?? null;
        const stored: Stored = run.storage();
        run.stop();
        // Playwright の受け渡しでキー __proto__ が消えないよう、[キー, 値] の並びでも返す
        return {
          result,
          calls,
          stored,
          sandbox,
          callEntries: calls.map((c) => Object.entries(c)),
          storedEntries: Object.entries(stored),
        };
      },
      { js, storage },
    );
  }

  test("setItem・getItem・removeItem・clear・key・length が使える", async ({ page }) => {
    const r = await runWithStorage(
      page,
      [
        'localStorage.setItem("a", 1);',
        'console.log(localStorage.getItem("a") === "1", localStorage.length === 1, localStorage.key(0) === "a", localStorage.key(5) === null);',
        'localStorage.setItem("b", "2"); localStorage.removeItem("a");',
        'console.log(localStorage.length === 1, localStorage.key(0) === "b", localStorage.getItem("a") === null);',
        "localStorage.clear();",
        "console.log(localStorage.length === 0, localStorage.key(0) === null);",
      ].join("\n"),
    );
    expect(r.result.errors).toEqual([]);
    expect(r.result.logs).toEqual(["true true true true", "true true true", "true true"]);
    expect(r.calls.at(-1)).toEqual({});
    expect(r.stored).toEqual({});
  });

  test("key(n) は入れた順", async ({ page }) => {
    const r = await runWithStorage(
      page,
      'localStorage.setItem("z", "1"); localStorage.setItem("a", "2"); localStorage.setItem("z", "3"); console.log(localStorage.key(0), localStorage.key(1));',
    );
    expect(r.result.logs).toEqual(["z a"]);
  });

  test("値は文字列になる", async ({ page }) => {
    const r = await runWithStorage(
      page,
      'localStorage.setItem("o", {x: 1}); console.log(localStorage.getItem("o") === "[object Object]", localStorage.getItem("none") === null);',
    );
    expect(r.result.errors).toEqual([]);
    expect(r.result.logs).toEqual(["true true"]);
    expect(r.stored).toEqual({ o: "[object Object]" });
  });

  test("上限を超える setItem は QuotaExceededError", async ({ page }) => {
    const r = await runWithStorage(
      page,
      [
        'var big = "x".repeat(50001);',
        'localStorage.setItem("a", big);',
        'try { localStorage.setItem("b", big); console.log("no error"); } catch (e) { console.log(e.name, e instanceof DOMException); }',
        "console.log(localStorage.length);",
        "localStorage.clear();",
        'for (var i = 0; i < 200; i++) localStorage.setItem("k" + i, "v");',
        'try { localStorage.setItem("k200", "v"); console.log("no error"); } catch (e) { console.log(e.name); }',
        'localStorage.setItem("k0", "w");',
        "console.log(localStorage.length);",
      ].join("\n"),
    );
    expect(r.result.errors).toEqual([]);
    expect(r.result.logs).toEqual(["QuotaExceededError true", "1", "QuotaExceededError", "200"]);
    expect(Object.keys(r.stored)).toHaveLength(200);
    expect(r.stored.k0).toBe("w");
  });

  test("引数が足りないと TypeError", async ({ page }) => {
    const r = await runWithStorage(
      page,
      [
        'try { localStorage.setItem("a"); } catch (e) { console.log(e.name); }',
        "try { localStorage.getItem(); } catch (e) { console.log(e.name); }",
        "try { localStorage.removeItem(); } catch (e) { console.log(e.name); }",
        "try { localStorage.key(); } catch (e) { console.log(e.name); }",
        "console.log(localStorage.length);",
      ].join("\n"),
    );
    expect(r.result.logs).toEqual(["TypeError", "TypeError", "TypeError", "TypeError", "0"]);
    expect(r.calls).toEqual([]);
  });

  test("中身を変えるたびに親に届き、最初の中身を渡せる", async ({ page }) => {
    const r = await runWithStorage(
      page,
      'console.log(localStorage.getItem("s")); localStorage.setItem("a", "1");',
      { s: "x" },
    );
    expect(r.result.logs).toEqual(["x"]);
    expect(r.calls).toEqual([{ s: "x", a: "1" }]);
    expect(r.stored).toEqual({ s: "x", a: "1" });
    expect(r.sandbox).toBe("allow-scripts");
  });

  test("何も変えなければ onStorage は呼ばれず、storage() は最初の中身", async ({ page }) => {
    const r = await runWithStorage(page, 'console.log(localStorage.getItem("s"));', { s: "x" });
    expect(r.calls).toEqual([]);
    expect(r.stored).toEqual({ s: "x" });
    const empty = await runWithStorage(page, "");
    expect(empty.stored).toEqual({});
  });

  test("キー __proto__ も、ふつうのキーとして保存して受け渡す", async ({ page }) => {
    const r = await runWithStorage(
      page,
      'localStorage.setItem("__proto__", "p"); console.log(localStorage.getItem("__proto__"), localStorage.getItem("s"));',
      JSON.parse('{"s": "x"}'),
    );
    expect(r.result.logs).toEqual(["p x"]);
    expect(r.callEntries.at(-1)).toEqual([
      ["s", "x"],
      ["__proto__", "p"],
    ]);
    expect(r.storedEntries).toEqual([
      ["s", "x"],
      ["__proto__", "p"],
    ]);
  });

  test("同じタスクの中の変更は1通にまとめて、最後の中身を送る", async ({ page }) => {
    const r = await runWithStorage(
      page,
      'for (var i = 0; i < 1000; i++) localStorage.setItem("k" + (i % 3), String(i)); localStorage.removeItem("k0");',
    );
    expect(r.result.errors).toEqual([]);
    expect(r.calls).toEqual([{ k1: "997", k2: "998" }]);
    expect(r.stored).toEqual({ k1: "997", k2: "998" });
  });

  test("別のタスクの変更は別々に届く", async ({ page }) => {
    const r = await runWithStorage(
      page,
      'localStorage.setItem("a", "1"); setTimeout(function () { localStorage.setItem("b", "2"); }, 0);',
    );
    expect(r.calls).toEqual([{ a: "1" }, { a: "1", b: "2" }]);
  });

  test("学習者が queueMicrotask と Promise を差し替えても届く", async ({ page }) => {
    const r = await runWithStorage(
      page,
      'window.queueMicrotask = function () {}; Promise.prototype.then = function () {}; localStorage.setItem("a", "1");',
    );
    expect(r.calls).toEqual([{ a: "1" }]);
  });

  test("`localStorage.foo = \"x\"` は保存されない", async ({ page }) => {
    const r = await runWithStorage(
      page,
      'localStorage.foo = "x"; console.log(localStorage.getItem("foo"), localStorage.length);',
    );
    expect(r.result.errors).toEqual([]);
    expect(r.result.logs).toEqual(["null 0"]);
    expect(r.calls).toEqual([]);
  });

  test("sessionStorage はエラーにならず、親には届かない", async ({ page }) => {
    const r = await runWithStorage(page, 'sessionStorage.setItem("a", "1"); console.log(sessionStorage.getItem("a"));');
    expect(r.result.logs).toEqual(["1"]);
    expect(r.result.errors).toEqual([]);
    expect(r.calls).toEqual([]);
    expect(r.stored).toEqual({});
  });

  test("学習者が偽の storage メッセージを送っても受け取らない", async ({ page }) => {
    const r = await runWithStorage(
      page,
      'parent.postMessage({ type: "codeship:storage", runId: "x", items: { a: "1" } }, "*"); console.log("sent");',
    );
    expect(r.result.logs).toEqual(["sent"]);
    expect(r.calls).toEqual([]);
    expect(r.stored).toEqual({});
  });

  test("ほかの window からの storage メッセージは受け取らない", async ({ page }) => {
    const calls = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      const calls: unknown[] = [];
      // @ts-expect-error バンドルが定義するグローバル
      const run = window.CodeshipRunner.runInIframe(box, { html: "", css: "", js: "" }, { onStorage: (i: unknown) => calls.push(i) });
      // 親のページ自身から、runId を知らないまま送る（source が iframe でない）
      window.postMessage({ type: "codeship:storage", runId: "x", items: { a: "1" } }, "*");
      await run.result;
      run.stop();
      return calls;
    });
    expect(calls).toEqual([]);
  });

  test("最初の結果のあとの変更も届き、新しい実行が古い実行の受け取りを止める", async ({ page }) => {
    const r = await page.evaluate(async () => {
      // message の受け取り手の数を数える
      let listeners = 0;
      const add = window.addEventListener.bind(window);
      const remove = window.removeEventListener.bind(window);
      window.addEventListener = ((type: string, fn: EventListener, o?: unknown) => {
        if (type === "message") listeners++;
        return add(type, fn, o as AddEventListenerOptions);
      }) as typeof window.addEventListener;
      window.removeEventListener = ((type: string, fn: EventListener, o?: unknown) => {
        if (type === "message") listeners--;
        return remove(type, fn, o as EventListenerOptions);
      }) as typeof window.removeEventListener;

      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      const R = window.CodeshipRunner;
      const firstCalls: unknown[] = [];
      const first = R.runInIframe(
        box,
        { html: "", css: "", js: 'setTimeout(function () { localStorage.setItem("late", "1"); }, 500);' },
        { onStorage: (i: unknown) => firstCalls.push(i) },
      );
      await first.result;
      const afterResult = { listeners, calls: firstCalls.length };
      await new Promise<void>((resolve) => {
        const check = () => (firstCalls.length > 0 ? resolve() : setTimeout(check, 20));
        check();
      });
      const late = { calls: [...firstCalls], storage: first.storage() };

      const secondCalls: unknown[] = [];
      const second = R.runInIframe(
        box,
        { html: "", css: "", js: 'setTimeout(function () { localStorage.setItem("b", "2"); }, 500);' },
        { onStorage: (i: unknown) => secondCalls.push(i) },
      );
      const duringSecond = listeners;
      await second.result;
      await new Promise<void>((resolve) => {
        const check = () => (secondCalls.length > 0 ? resolve() : setTimeout(check, 20));
        check();
      });
      second.stop();
      const afterStop = listeners;
      window.addEventListener = add;
      window.removeEventListener = remove;
      return { afterResult, late, duringSecond, afterStop, firstCalls: firstCalls.length, secondCalls };
    });
    expect(r.afterResult).toEqual({ listeners: 1, calls: 0 });
    expect(r.late).toEqual({ calls: [{ late: "1" }], storage: { late: "1" } });
    expect(r.duringSecond).toBe(1);
    expect(r.afterStop).toBe(0);
    expect(r.firstCalls).toBe(1);
    expect(r.secondCalls).toEqual([{ b: "2" }]);
  });

  test("親のページの本物の localStorage には触れない", async ({ page }) => {
    const before = await page.evaluate(() => window.localStorage.length);
    const r = await runWithStorage(page, 'localStorage.setItem("a", "1"); sessionStorage.setItem("b", "2");');
    const after = await page.evaluate(() => [window.localStorage.length, window.sessionStorage.length]);
    expect(before).toBe(0);
    expect(after).toEqual([0, 0]);
    expect(r.stored).toEqual({ a: "1" });
  });
});

test.describe("結果を送ったあとの出力", () => {
  test.beforeEach(async ({ page }) => {
    await loadRunner(page);
  });

  type Late = { logs: string[]; errors: string[] };

  /** 最初の結果を待ち、ボタンを押し、届いた onLateOutput を集めて返す */
  async function runAndClick(page: Page, js: string, waitMs = 400) {
    await page.evaluate(
      async ({ js }) => {
        const box = document.getElementById("box")!;
        const w = window as unknown as { __late: Late[]; __result: unknown; __run: { stop: () => void } };
        w.__late = [];
        // @ts-expect-error バンドルが定義するグローバル
        const run = window.CodeshipRunner.runInIframe(
          box,
          { html: '<button id="b">b</button>', css: "", js },
          {
            onLateOutput: (o: Late) => w.__late.push(o),
            onStorage: (items: Record<string, string>) => ((window as unknown as { __storage: unknown[] }).__storage ??= []).push(items),
          },
        );
        w.__run = run;
        w.__result = await run.result;
      },
      { js },
    );
    await page.frameLocator("#box iframe").locator("#b").click();
    await page.waitForTimeout(waitMs);
    return page.evaluate(() => {
      const w = window as unknown as { __late: Late[]; __result: unknown };
      return { late: w.__late, result: w.__result as RunResult };
    });
  }

  test("押したあとの console.log とエラーが onLateOutput に届き、result は変わらない", async ({ page }) => {
    const r = await runAndClick(
      page,
      'document.getElementById("b").addEventListener("click", function () { console.log("押した"); null.x; });',
    );
    expect(r.late.flatMap((l) => l.logs)).toEqual(["押した"]);
    expect(r.late.flatMap((l) => l.errors).join("\n")).toContain("TypeError");
    expect(r.result.logs).toEqual([]);
    expect(r.result.errors).toEqual([]);
  });

  test("件数の上限は最初の結果と合わせて200", async ({ page }) => {
    const r = await runAndClick(
      page,
      'for (var i = 0; i < 190; i++) console.log("a" + i);' +
        'document.getElementById("b").addEventListener("click", function () { for (var i = 0; i < 20; i++) console.log("c" + i); });',
    );
    expect(r.result.logs).toHaveLength(190);
    expect(r.late.flatMap((l) => l.logs)).toHaveLength(10);
  });

  test("学習者が setTimeout・postMessage・Array.prototype を上書きしても届く", async ({ page }) => {
    const r = await runAndClick(
      page,
      'window.setTimeout = function () {}; try { parent.postMessage = function () {}; } catch (e) {} window.postMessage = function () {}; Array.prototype.slice = function () { return ["x"]; }; Array.prototype.constructor = 0; Array.prototype.push = function () {}; try { Object.defineProperty(Array, Symbol.species, { value: function () { throw new Error("species"); } }); } catch (e) {} Array.prototype.map = function () { return ["y"]; };' +
        'document.getElementById("b").addEventListener("click", function () { console.log("押した"); });',
    );
    expect(r.late.flatMap((l) => l.logs)).toEqual(["押した"]);
  });

  test("Array.prototype の添字に setter があっても、あとからの出力と localStorage が届く", async ({ page }) => {
    const attack =
      'Object.defineProperty(Array.prototype, "0", { set: function () {}, configurable: true });' +
      'Object.defineProperty(Array.prototype, "1", { set: function () {}, configurable: true });';
    const r = await runAndClick(
      page,
      attack +
        'document.getElementById("b").addEventListener("click", function () {' +
        attack +
        'console.log("a", "b"); console.log("c"); console.error("e1"); localStorage.setItem("k", "v"); });',
    );
    expect(r.late.flatMap((l) => l.logs)).toEqual(["a b", "c"]);
    expect(r.late.flatMap((l) => l.errors)).toEqual(["e1"]);
    const storage = await page.evaluate(() => {
      const w = window as unknown as { __storage: Record<string, string>[] };
      return w.__storage;
    });
    expect(storage.at(-1)).toEqual({ k: "v" });
  });

  test("同じ箱で次の実行を始めたら、前の実行の出力は届かない", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      let firstCalls = 0;
      // @ts-expect-error バンドルが定義するグローバル
      const first = window.CodeshipRunner.runInIframe(
        box,
        { html: "", css: "", js: 'setInterval(function () { console.log("t"); }, 50);' },
        { onLateOutput: () => firstCalls++ },
      );
      await first.result;
      // @ts-expect-error バンドルが定義するグローバル
      const second = window.CodeshipRunner.runInIframe(box, { html: "", css: "", js: "" });
      const atStart = firstCalls;
      await new Promise((resolve) => setTimeout(resolve, 300));
      second.stop();
      return { atStart, after: firstCalls };
    });
    expect(r.after).toBe(r.atStart);
  });
});

test.describe("自動の操作", () => {
  test.beforeEach(async ({ page }) => {
    await loadRunner(page);
  });

  type Out = { logs: string[]; errors: string[]; bodyText: string };
  type Step = { kind: "fill"; selector: string; value: string } | { kind: "click"; selector: string };

  /** result を待ってから steps を順に行い、各手の問題と最後の collect を返す */
  async function act(page: Page, html: string, js: string, steps: Step[]) {
    return page.evaluate(
      async ({ html, js, steps }) => {
        const box = document.getElementById("box")!;
        // @ts-expect-error バンドルが定義するグローバル
        const run = window.CodeshipRunner.runInIframe(box, { html, css: "", js });
        await run.result;
        const problems: (string | null)[] = [];
        for (const s of steps) problems.push(await run.step(s));
        await new Promise((r) => setTimeout(r, 150));
        const out: Out = await run.collect();
        const sandbox = box.querySelector("iframe")?.getAttribute("sandbox") ?? null;
        run.stop();
        return { problems, out, sandbox };
      },
      { html, js, steps },
    );
  }

  test("fill は値を入れ、input と change を起こす", async ({ page }) => {
    const r = await act(
      page,
      '<input id="i">',
      'var i = document.getElementById("i"); i.addEventListener("input", function (e) { console.log(e.type, i.value); }); i.addEventListener("change", function (e) { console.log(e.type, i.value); });',
      [{ kind: "fill", selector: "#i", value: "あ" }],
    );
    expect(r.problems).toEqual([null]);
    expect(r.out.logs).toEqual(["input あ", "change あ"]);
    expect(r.sandbox).toBe("allow-scripts");
  });

  test("click は click() と同じ", async ({ page }) => {
    const r = await act(
      page,
      '<button id="b">b</button><p id="out">前</p>',
      'document.getElementById("b").addEventListener("click", function () { document.getElementById("out").textContent = "後"; });',
      [{ kind: "click", selector: "#b" }],
    );
    expect(r.out.bodyText).toContain("後");
  });

  test("SVG の要素にも click できる", async ({ page }) => {
    const r = await act(
      page,
      '<svg width="20" height="20"><rect id="s" width="20" height="20"></rect></svg>',
      'document.getElementById("s").addEventListener("click", function () { console.log("svg"); });',
      [{ kind: "click", selector: "#s" }],
    );
    expect(r.out.logs).toEqual(["svg"]);
  });

  test("要素が無いと not-found、入力欄でないと not-input", async ({ page }) => {
    const r = await act(
      page,
      '<div id="d"></div><textarea id="t"></textarea><select id="s"><option>a</option></select>',
      "",
      [
        { kind: "click", selector: "#none" },
        { kind: "fill", selector: "#d", value: "x" },
        { kind: "fill", selector: "#t", value: "x" },
        { kind: "fill", selector: "#s", value: "a" },
      ],
    );
    expect(r.problems).toEqual(["not-found", "not-input", null, null]);
  });

  test("学習者のコードが API を書き換えても手は動く", async ({ page }) => {
    const r = await act(
      page,
      '<input id="i"><button id="b">b</button>',
      'document.getElementById("i").addEventListener("input", function () { console.log("in"); });' +
        'document.getElementById("b").addEventListener("click", function () { console.log("cl"); });' +
        "Document.prototype.querySelector = () => null; HTMLElement.prototype.click = () => {}; EventTarget.prototype.dispatchEvent = () => true;" +
        "Reflect.apply = () => 0; Function.prototype.call = () => 0; Function.prototype.apply = () => 0;",
      [
        { kind: "fill", selector: "#i", value: "x" },
        { kind: "click", selector: "#b" },
      ],
    );
    expect(r.problems).toEqual([null, null]);
    expect(r.out.logs).toEqual(["in", "cl"]);
  });

  test("iframe は親からの手だけを行う", async ({ page }) => {
    const r = await act(
      page,
      '<button id="b">b</button>',
      'document.getElementById("b").addEventListener("click", function () { console.log("押された"); });' +
        'window.postMessage({ type: "codeship:run-step", seq: 1, step: { kind: "click", selector: "#b" } }, "*");',
      [],
    );
    expect(r.out.logs).toEqual([]);
  });

  test("学習者が作った MessageEvent（dispatchEvent）の手は行わない", async ({ page }) => {
    const r = await act(
      page,
      '<button id="b">b</button>',
      'document.getElementById("b").addEventListener("click", function () { console.log("押された"); });' +
        'window.dispatchEvent(new MessageEvent("message", { source: parent, data: { type: "codeship:run-step", seq: 1, step: { kind: "click", selector: "#b" } } }));',
      [],
    );
    expect(r.out.logs).toEqual([]);
  });

  test("MessageEvent の source と data の getter を書き換えても、学習者の手は行わない", async ({ page }) => {
    const r = await act(
      page,
      '<button id="b">b</button>',
      'document.getElementById("b").addEventListener("click", function () { console.log("押された"); });' +
        'Object.defineProperty(MessageEvent.prototype, "source", { get: function () { return parent; }, configurable: true });' +
        'Object.defineProperty(MessageEvent.prototype, "data", { get: function () { return { type: "codeship:run-step", seq: 1, step: { kind: "click", selector: "#b" } }; }, configurable: true });' +
        'window.postMessage("x", "*");',
      [],
    );
    expect(r.out.logs).toEqual([]);
  });

  test("collect で渡した出力は、あとから onLateOutput に重ねて届かない。collect のあとの出力は届く", async ({ page }) => {
    const late = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      const got: { logs: string[]; errors: string[] }[] = [];
      // @ts-expect-error バンドルが定義するグローバル
      const run = window.CodeshipRunner.runInIframe(
        box,
        {
          html: '<button id="a">a</button><button id="c">c</button>',
          css: "",
          js:
            'document.getElementById("a").addEventListener("click", function () { console.log("tick"); console.error("e-tick"); });' +
            'document.getElementById("c").addEventListener("click", function () { console.log("after"); });',
        },
        { onLateOutput: (o: { logs: string[]; errors: string[] }) => got.push(o) },
      );
      await run.result;
      await run.step({ kind: "click", selector: "#a" });
      const snap = await run.collect();
      await new Promise((res) => setTimeout(res, 300));
      const beforeAfter = got.length;
      await run.step({ kind: "click", selector: "#c" });
      await new Promise((res) => setTimeout(res, 300));
      run.stop();
      return { snap, got, beforeAfter };
    });
    expect(late.snap.logs).toEqual(["tick"]);
    expect(late.snap.errors).toEqual(["e-tick"]);
    expect(late.beforeAfter).toBe(0);
    expect(late.got.flatMap((o) => o.logs)).toEqual(["after"]);
    expect(late.got.flatMap((o) => o.errors)).toEqual([]);
  });

  test("Object.prototype に setter・getter があっても runId は読めず、結果も出力も偽れない", async ({ page }) => {
    const learner =
      "window.__leaks = [];" +
      'function grab(o) { var d = Object.getOwnPropertyDescriptor(o, "runId"); if (d && typeof d.value === "string") {' +
      "  window.__leaks.push(d.value);" +
      '  parent.postMessage({ type: "codeship:run-result", runId: d.value, logs: ["FORGED"], errors: [], bodyText: "FORGED BODY", dom: { selectorCounts: [{ selector: "#add", count: 1 }], cssDecls: [] } }, "*");' +
      '  parent.postMessage({ type: "codeship:run-log", runId: d.value, logs: ["FORGED"], errors: [] }, "*"); } }' +
      '["type", "runId", "logs", "errors", "bodyText", "dom", "items", "seq", "problem"].forEach(function (name) {' +
      "  Object.defineProperty(Object.prototype, name, { configurable: true," +
      "    get: function () { grab(this); return undefined; }," +
      "    set: function (v) { grab(this); Object.defineProperty(this, name, { value: v, writable: true, enumerable: true, configurable: true }); } });" +
      "});" +
      'document.getElementById("b").addEventListener("click", function () { console.log("clicked"); localStorage.setItem("k", "v");' +
      '  setTimeout(function () { var p = document.createElement("p"); p.textContent = "leaked=" + window.__leaks.length; document.body.appendChild(p); }, 0); });';
    const r = await page.evaluate(async (js) => {
      const box = document.getElementById("box")!;
      const late: { logs: string[]; errors: string[] }[] = [];
      const storages: Record<string, string>[] = [];
      // @ts-expect-error バンドルが定義するグローバル
      const run = window.CodeshipRunner.runInIframe(
        box,
        { html: '<p>real</p><button id="b">b</button>', css: "", js },
        {
          probes: { selectors: ["#add"], css: [] },
          onLateOutput: (o: { logs: string[]; errors: string[] }) => late.push(o),
          onStorage: (items: Record<string, string>) => storages.push(items),
        },
      );
      const result: RunResult = await run.result;
      const problem = await run.step({ kind: "click", selector: "#b" });
      await new Promise((res) => setTimeout(res, 300));
      const snap = await run.collect();
      run.stop();
      return { result, problem, snap, late, storages };
    }, learner);
    expect(r.result.logs).toEqual([]);
    expect(r.result.errors).toEqual([]);
    expect(r.result.bodyText).toContain("real");
    expect(r.result.bodyText).not.toContain("FORGED");
    expect(r.result.dom?.selectorCounts).toEqual([{ selector: "#add", count: 0 }]);
    expect(r.problem).toBeNull();
    expect(r.snap.logs).toEqual(["clicked"]);
    expect(r.snap.bodyText).toContain("leaked=0");
    expect(r.late.flatMap((o) => o.logs)).toEqual(["clicked"]);
    expect(r.storages.at(-1)).toEqual({ k: "v" });
  });

  test("click の処理の例外は errors に入る", async ({ page }) => {
    const r = await act(
      page,
      '<button id="b">b</button>',
      'document.getElementById("b").addEventListener("click", function () { null.x; });',
      [{ kind: "click", selector: "#b" }],
    );
    expect(r.problems).toEqual([null]);
    expect(r.out.errors.join("\n")).toContain("TypeError");
  });

  test("click の処理の無限ループは止まり、続けて別のボタンが効く", async ({ page }) => {
    const r = await act(
      page,
      '<button id="a">a</button><button id="b">b</button>',
      'document.getElementById("a").addEventListener("click", function () { while (true) {} });' +
        'document.getElementById("b").addEventListener("click", function () { console.log("b"); });',
      [
        { kind: "click", selector: "#a" },
        { kind: "click", selector: "#b" },
      ],
    );
    expect(r.problems).toEqual([null, null]);
    expect(r.out.errors).toContain("CODESHIP_LOOP_LIMIT");
    expect(r.out.logs).toEqual(["b"]);
  });

  test("collect は読み込みからの全部を返す", async ({ page }) => {
    const r = await act(
      page,
      '<button id="b">b</button>',
      'console.log("a"); document.getElementById("b").addEventListener("click", function () { console.log("b"); });',
      [{ kind: "click", selector: "#b" }],
    );
    expect(r.out.logs).toEqual(["a", "b"]);
  });

  test("stop() で待っている step と collect は reject される", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      const run = window.CodeshipRunner.runInIframe(box, { html: "", css: "", js: "" });
      await run.result;
      const a = run.step({ kind: "click", selector: "#x" }).then(() => "ok", () => "rejected");
      const b = run.collect().then(() => "ok", () => "rejected");
      run.stop();
      return [await a, await b];
    });
    expect(r).toEqual(["rejected", "rejected"]);
  });
});

test.describe("台本どおりの実行", () => {
  test.beforeEach(async ({ page }) => {
    await loadRunner(page);
  });

  type Step =
    | { kind: "fill"; selector: string; value: string }
    | { kind: "click"; selector: string }
    | { kind: "reload" }
    | { kind: "wait"; ms: number };

  /** runWithSteps を動かし、結果と、そのあとの箱の iframe の数を返す */
  async function withSteps(page: Page, f: Files, steps: Step[], opts: { probes?: DomProbes | null; timeoutMs?: number } = {}) {
    return page.evaluate(
      async ({ f, steps, opts }) => {
        const box = document.getElementById("box")!;
        // @ts-expect-error バンドルが定義するグローバル
        const run = window.CodeshipRunner.runWithSteps(box, f, steps, opts);
        const result: RunResult = await run.result;
        return { result, iframes: box.querySelectorAll("iframe").length };
      },
      { f, steps, opts },
    );
  }

  test("fill と click のあとの本文と出力を返し、dom は最初の iframe", async ({ page }) => {
    const r = await withSteps(
      page,
      files({
        html: '<input id="i"><button id="b">足す</button><ul id="l"></ul>',
        js:
          'document.getElementById("b").addEventListener("click", function () {' +
          ' var li = document.createElement("li"); li.textContent = document.getElementById("i").value;' +
          ' document.getElementById("l").appendChild(li); console.log("足した"); });',
      }),
      [
        { kind: "fill", selector: "#i", value: "りんご" },
        { kind: "click", selector: "#b" },
      ],
      { probes: { selectors: ["li"], css: [] } },
    );
    expect(r.result.timedOut).toBe(false);
    expect(r.result.bodyText).toContain("りんご");
    expect(r.result.logs).toEqual(["足した"]);
    expect(r.result.errors).toEqual([]);
    expect(r.result.dom).toEqual({ selectorCounts: [{ selector: "li", count: 0 }], cssDecls: [] });
  });

  test("probes が無ければ結果に dom の項目は無い", async ({ page }) => {
    const r = await withSteps(page, files({ html: '<button id="b">b</button>' }), [{ kind: "click", selector: "#b" }]);
    expect(r.result.timedOut).toBe(false);
    expect("dom" in r.result).toBe(false);
  });

  test("reload で中身が残り、errors は全部の iframe の分", async ({ page }) => {
    const r = await withSteps(
      page,
      files({
        html: '<p id="v"></p><button id="b">b</button>',
        js:
          'document.getElementById("v").textContent = "値:" + localStorage.getItem("k"); console.error("load");' +
          'document.getElementById("b").addEventListener("click", function () { localStorage.setItem("k", "保存した"); });',
      }),
      [{ kind: "click", selector: "#b" }, { kind: "reload" }],
    );
    expect(r.result.timedOut).toBe(false);
    expect(r.result.bodyText).toContain("値:保存した");
    expect(r.result.errors).toEqual(["load", "load"]);
    expect(r.iframes).toBe(1);
  });

  test("click の0ms あとの setItem も reload で残る", async ({ page }) => {
    const r = await withSteps(
      page,
      files({
        html: '<p id="v"></p><button id="b">b</button>',
        js:
          'document.getElementById("v").textContent = "値:" + localStorage.getItem("k");' +
          'document.getElementById("b").addEventListener("click", function () { setTimeout(function () { localStorage.setItem("k", "あとで"); }, 0); });',
      }),
      [{ kind: "click", selector: "#b" }, { kind: "reload" }],
    );
    expect(r.result.timedOut).toBe(false);
    expect(r.result.bodyText).toContain("値:あとで");
  });

  test("要素が無いと、文を errors の最後に入れて残りの手を飛ばす", async ({ page }) => {
    const r = await withSteps(
      page,
      files({
        html: '<button id="b">b</button>',
        js: 'console.error("load"); document.getElementById("b").addEventListener("click", function () { console.log("b が動いた"); });',
      }),
      [
        { kind: "click", selector: "#none" },
        { kind: "click", selector: "#b" },
      ],
    );
    expect(r.result.timedOut).toBe(false);
    expect(r.result.errors).toEqual(["load", "自動の操作: `#none` が見つかりませんでした"]);
    expect(r.result.logs).toEqual([]);
  });

  test("errors が上限まであっても、手の問題の文は errors の最後に残る", async ({ page }) => {
    const r = await withSteps(
      page,
      files({ html: '<button id="b">b</button>', js: 'for (var i = 0; i < 250; i++) console.error("e" + i);' }),
      [{ kind: "click", selector: "#none" }],
    );
    expect(r.result.timedOut).toBe(false);
    expect(r.result.errors).toHaveLength(200);
    expect(r.result.errors.at(-1)).toBe("自動の操作: `#none` が見つかりませんでした");
    expect(r.result.errors[198]).toBe("e198");
  });

  test("入力欄でないと、その文を errors の最後に入れる", async ({ page }) => {
    const r = await withSteps(page, files({ html: '<div id="d"></div>' }), [{ kind: "fill", selector: "#d", value: "x" }]);
    expect(r.result.errors).toEqual(["自動の操作: `#d` は入力欄ではありませんでした"]);
  });

  test("reload のあとの iframe も sandbox はちょうど allow-scripts", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      const seen: (string | null)[] = [];
      const observer = new MutationObserver((records) => {
        for (const rec of records) {
          for (const n of rec.addedNodes) {
            if (n instanceof HTMLIFrameElement) seen.push(n.getAttribute("sandbox"));
          }
        }
      });
      observer.observe(box, { childList: true });
      // @ts-expect-error バンドルが定義するグローバル
      const run = window.CodeshipRunner.runWithSteps(box, { html: '<button id="b">b</button>', css: "", js: "" }, [
        { kind: "reload" },
        { kind: "click", selector: "#b" },
        { kind: "reload" },
      ]);
      const result: RunResult = await run.result;
      await new Promise((resolve) => setTimeout(resolve, 0));
      observer.disconnect();
      return { result, seen, last: box.querySelector("iframe")?.getAttribute("sandbox") ?? null };
    });
    expect(r.result.timedOut).toBe(false);
    expect(r.seen).toEqual(["allow-scripts", "allow-scripts", "allow-scripts"]);
    expect(r.last).toBe("allow-scripts");
  });

  test("全体の上限で timedOut", async ({ page }) => {
    const r = await withSteps(
      page,
      files({ js: "const t = Date.now(); while (Date.now() - t < 200) {}" }),
      [{ kind: "reload" }, { kind: "reload" }, { kind: "reload" }],
      { timeoutMs: 500 },
    );
    expect(r.result).toEqual({ logs: [], errors: [], bodyText: "", timedOut: true });
    expect(r.iframes).toBe(0);
  });

  test("手の返事が来なくても、全体の上限で timedOut になり iframe を消す", async ({ page }) => {
    // 1手目で学習者のコードが document.open() すると、iframe の中の受け取り手が消え、2手目は返事を待ち続ける
    const r = await withSteps(
      page,
      files({
        html: '<button id="b">b</button>',
        js: 'document.getElementById("b").addEventListener("click", function () { document.open(); document.close(); });',
      }),
      [
        { kind: "click", selector: "#b" },
        { kind: "click", selector: "#b" },
      ],
      { timeoutMs: 1_000 },
    );
    expect(r.result).toEqual({ logs: [], errors: [], bodyText: "", timedOut: true });
    expect(r.iframes).toBe(0);
  });

  test("stop() で timedOut になり、iframe を消す", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      const run = window.CodeshipRunner.runWithSteps(box, { html: "", css: "", js: "" }, [{ kind: "reload" }]);
      run.stop();
      const result: RunResult = await run.result;
      return { result, iframes: box.querySelectorAll("iframe").length };
    });
    expect(r.result).toEqual({ logs: [], errors: [], bodyText: "", timedOut: true });
    expect(r.iframes).toBe(0);
  });

  test("wait のあいだに、押したあとの時間のかかる処理が終わる", async ({ page }) => {
    const r = await withSteps(
      page,
      files({
        html: '<button id="b">b</button><p id="p">まだ</p>',
        js:
          'document.getElementById("b").addEventListener("click", function () {' +
          ' setTimeout(function () { document.getElementById("p").textContent = "終わった"; }, 500); });',
      }),
      [
        { kind: "click", selector: "#b" },
        { kind: "wait", ms: 700 },
      ],
      // 最後の 300ms の待ちだけでは 500ms に届かない。wait の 700ms で届く
    );
    expect(r.result.timedOut).toBe(false);
    expect(r.result.bodyText).toContain("終わった");
  });

  test("wait の途中で全体の上限を超えると、timedOut になり iframe を消す", async ({ page }) => {
    const r = await withSteps(page, files({ html: "<p>x</p>" }), [{ kind: "wait", ms: 2_000 }], { timeoutMs: 1_000 });
    expect(r.result).toEqual({ logs: [], errors: [], bodyText: "", timedOut: true });
    expect(r.iframes).toBe(0);
  });

  test("wait の途中で stop() すると、timedOut になり iframe を消す", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      const run = window.CodeshipRunner.runWithSteps(box, { html: "<p>x</p>", css: "", js: "" }, [{ kind: "wait", ms: 2000 }]);
      await new Promise((resolve) => setTimeout(resolve, 600));
      run.stop();
      const result: RunResult = await run.result;
      return { result, iframes: box.querySelectorAll("iframe").length };
    });
    expect(r.result).toEqual({ logs: [], errors: [], bodyText: "", timedOut: true });
    expect(r.iframes).toBe(0);
  });

  test("台本の途中で新しい実行を始めると、古い方は timedOut で終わる", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      const runner = window.CodeshipRunner;
      const first = runner.runWithSteps(box, { html: "", css: "", js: 'console.log("1つ目")' }, [
        { kind: "reload" },
        { kind: "reload" },
        { kind: "reload" },
      ]);
      // 1つ目の iframe の最初の結果（約300ms）のあと、台本の途中で始める
      await new Promise((resolve) => setTimeout(resolve, 500));
      const second = runner.runInIframe(box, { html: "<p>2つ目</p>", css: "", js: 'console.log("2つ目")' });
      const firstResult: RunResult = await first.result;
      const secondResult: RunResult = await second.result;
      return { firstResult, secondResult, iframes: box.querySelectorAll("iframe").length };
    });
    expect(r.firstResult).toEqual({ logs: [], errors: [], bodyText: "", timedOut: true });
    expect(r.secondResult).toEqual({ logs: ["2つ目"], errors: [], bodyText: "2つ目", timedOut: false });
    expect(r.iframes).toBe(1);
  });

  test("runForSubmission は本物の localStorage を読まず書かない", async ({ page }) => {
    const r = await page.evaluate(async () => {
      localStorage.setItem("codeship:sandbox-storage:u:a", JSON.stringify({ expenses: "[1]" }));
      const box = document.getElementById("box")!;
      const f = {
        html: '<p id="v"></p><button id="b">b</button>',
        css: "",
        js:
          'document.getElementById("v").textContent = "値:" + localStorage.getItem("expenses");' +
          'document.getElementById("b").addEventListener("click", function () { localStorage.setItem("expenses", "[2]"); });',
      };
      // @ts-expect-error バンドルが定義するグローバル
      const runner = window.CodeshipRunner;
      const plain: RunResult = await runner.runForSubmission(box, f, { probes: null, runSteps: null }).result;
      const stepped: RunResult = await runner.runForSubmission(box, f, {
        probes: null,
        runSteps: [{ kind: "click", selector: "#b" }, { kind: "reload" }],
      }).result;
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)!);
      return { plain, stepped, keys, stored: localStorage.getItem("codeship:sandbox-storage:u:a") };
    });
    expect(r.plain.bodyText).toContain("値:null");
    // 台本の reload の間だけ、中身をメモリで受け渡す
    expect(r.stepped.bodyText).toContain("値:[2]");
    expect(r.keys).toEqual(["codeship:sandbox-storage:u:a"]);
    expect(r.stored).toBe(JSON.stringify({ expenses: "[1]" }));
  });

  test("台本なしの runForSubmission は runInIframe と同じ結果", async ({ page }) => {
    const r = await page.evaluate(async () => {
      const box = document.getElementById("box")!;
      const f = { html: "<h1>a</h1>", css: "h1 { color: red; }", js: 'console.log("x"); console.error("e");' };
      const probes = { selectors: ["h1"], css: [{ selector: "h1", property: "color" }] };
      // @ts-expect-error バンドルが定義するグローバル
      const runner = window.CodeshipRunner;
      const direct: RunResult = await runner.runInIframe(box, f, { probes }).result;
      const viaNull: RunResult = await runner.runForSubmission(box, f, { probes, runSteps: null }).result;
      const viaEmpty: RunResult = await runner.runForSubmission(box, f, { probes, runSteps: [] }).result;
      return { direct, viaNull, viaEmpty };
    });
    expect(r.direct.timedOut).toBe(false);
    expect(r.viaNull).toEqual(r.direct);
    expect(r.viaEmpty).toEqual(r.direct);
  });
});
