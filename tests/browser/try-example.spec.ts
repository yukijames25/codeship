import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const ORIGIN = "http://codeship.test";

async function openParent(page: Page) {
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><html><head><title>parent</title></head><body><div id=a></div><div id=b></div></body></html>",
    }),
  );
  await page.goto(`${ORIGIN}/`);
}

let bundle: string | undefined;
async function loadHelper(page: Page) {
  if (!bundle) {
    const out = await build({
      entryPoints: [fileURLToPath(new URL("../../src/lib/runner/run-try-example.ts", import.meta.url))],
      bundle: true,
      write: false,
      format: "iife",
      globalName: "TryHelper",
      platform: "browser",
    });
    bundle = out.outputFiles[0].text;
  }
  await page.addScriptTag({ content: bundle });
}

test.beforeEach(async ({ page }) => {
  await openParent(page);
  await loadHelper(page);
});

test("同じページの2つの例は、それぞれ自分の出力だけを返す", async ({ page }) => {
  const r = await page.evaluate(async () => {
    // @ts-expect-error バンドルが定義するグローバル
    const run = window.TryHelper.runTryExample;
    const a = document.getElementById("a")!;
    const b = document.getElementById("b")!;
    const first = run(a, { html: "", css: "", js: 'console.log("A1")' });
    const second = run(b, { html: "", css: "", js: 'console.log("B1")' });
    const [ra1, rb1] = await Promise.all([first.result, second.result]);
    // 1つ目をもう一度動かしても、2つ目の iframe はそのまま
    const bIframe = b.querySelector("iframe");
    const again = run(a, { html: "", css: "", js: 'console.log("A2")' });
    const ra2 = await again.result;
    return { ra1, rb1, ra2, bSame: b.querySelector("iframe") === bIframe, bCount: b.children.length };
  });
  expect(r.ra1.logs).toEqual(["A1"]);
  expect(r.rb1.logs).toEqual(["B1"]);
  expect(r.ra2.logs).toEqual(["A2"]);
  expect(r.bSame).toBe(true);
  expect(r.bCount).toBe(1);
});

test("1つ目を止めても2つ目の結果は変わらない", async ({ page }) => {
  const r = await page.evaluate(async () => {
    // @ts-expect-error バンドルが定義するグローバル
    const run = window.TryHelper.runTryExample;
    const a = document.getElementById("a")!;
    const b = document.getElementById("b")!;
    const first = run(a, { html: "", css: "", js: 'console.log("A")' });
    const second = run(b, { html: "", css: "", js: 'console.log("B")' });
    first.stop();
    const rb = await second.result;
    return { rb, aIframes: a.querySelectorAll("iframe").length };
  });
  expect(r.rb.logs).toEqual(["B"]);
  expect(r.rb.timedOut).toBe(false);
  expect(r.aIframes).toBe(0);
});

test("HTML の見た目を出す iframe は allow-scripts のみ", async ({ page }) => {
  const sandbox = await page.evaluate(async () => {
    // @ts-expect-error バンドルが定義するグローバル
    const run = window.TryHelper.runTryExample;
    const a = document.getElementById("a")!;
    const x = run(a, { html: "<p>やあ</p>", css: "p{color:red}", js: "" });
    await x.result;
    return a.querySelector("iframe")!.getAttribute("sandbox");
  });
  expect(sandbox).toBe("allow-scripts");
});

test("動かしたあとのプレビューはそのまま操作できる（ボタンを押すとページが変わる）", async ({ page }) => {
  await page.evaluate(async () => {
    // @ts-expect-error バンドルが定義するグローバル
    const run = window.TryHelper.runTryExample;
    const a = document.getElementById("a")!;
    const x = run(a, {
      html: '<button id="btn">押す</button><p id="out">まだ</p>',
      css: "",
      js: 'document.getElementById("btn").addEventListener("click", function () { document.getElementById("out").textContent = "押した"; });',
    });
    await x.result;
  });
  const frame = page.frameLocator("#a iframe");
  await expect(frame.locator("#out")).toHaveText("まだ");
  await frame.locator("#btn").click();
  await expect(frame.locator("#out")).toHaveText("押した");
  // 結果が出てから時間がたっても iframe は残っている
  await page.waitForTimeout(500);
  await expect(page.locator("#a iframe")).toHaveCount(1);
});

test("0日目の「動かしてみる」の構文エラーは、解説に書いてある文と同じ", async ({ page }) => {
  const md = readFileSync(fileURLToPath(new URL("../../content/lessons/day0-how-to-use.md", import.meta.url)), "utf8");
  const js = /```try-js\n([\s\S]*?)```/.exec(md)?.[1];
  const promised = /^`(SyntaxError: [^`]+)`$/m.exec(md)?.[1];
  expect(js).toBeTruthy();
  expect(promised).toBeTruthy();
  const r = await page.evaluate(async (code) => {
    // @ts-expect-error バンドルが定義するグローバル
    const run = window.TryHelper.runTryExample;
    return await run(document.getElementById("a")!, { html: "", css: "", js: code }).result;
  }, js!);
  expect(r.errors[0]).toBe(promised);
});

test("構文エラー以外のエラー文はそのまま", async ({ page }) => {
  const r = await page.evaluate(async () => {
    // @ts-expect-error バンドルが定義するグローバル
    const run = window.TryHelper.runTryExample;
    return await run(document.getElementById("a")!, { html: "", css: "", js: "console.log(nothing)" }).result;
  });
  expect(r.errors[0]).toMatch(/^ReferenceError: nothing is not defined$/);
});

test("同じ例の中身は、動かし直しても残る", async ({ page }) => {
  const r = await page.evaluate(async () => {
    // @ts-expect-error バンドルが定義するグローバル
    const run = window.TryHelper.runTryExample;
    const a = document.getElementById("a")!;
    const holder: { items: Record<string, string> } = { items: {} };
    const opts = () => ({
      storage: holder.items,
      onStorage: (s: Record<string, string>) => {
        holder.items = s;
      },
    });
    await run(a, { html: "", css: "", js: 'localStorage.setItem("n", "1")' }, opts()).result;
    const second = await run(a, { html: "", css: "", js: 'console.log(String(localStorage.getItem("n")))' }, opts()).result;
    return { logs: second.logs, items: holder.items };
  });
  expect(r.logs).toEqual(["1"]);
  expect(r.items).toEqual({ n: "1" });
});

test("別の例とは分かれ、本物の localStorage には書かない", async ({ page }) => {
  const r = await page.evaluate(async () => {
    // @ts-expect-error バンドルが定義するグローバル
    const run = window.TryHelper.runTryExample;
    const a = document.getElementById("a")!;
    const b = document.getElementById("b")!;
    const ha: { items: Record<string, string> } = { items: {} };
    const hb: { items: Record<string, string> } = { items: {} };
    const opts = (h: { items: Record<string, string> }) => ({
      storage: h.items,
      onStorage: (s: Record<string, string>) => {
        h.items = s;
      },
    });
    await run(a, { html: "", css: "", js: 'localStorage.setItem("n", "1")' }, opts(ha)).result;
    const rb = await run(b, { html: "", css: "", js: 'console.log(String(localStorage.getItem("n")))' }, opts(hb)).result;
    return { logs: rb.logs, realLength: window.localStorage.length };
  });
  expect(r.logs).toEqual(["null"]);
  expect(r.realLength).toBe(0);
});

test("動かしたあとのボタンの console.log が届く", async ({ page }) => {
  await page.evaluate(async () => {
    // @ts-expect-error バンドルが定義するグローバル
    const run = window.TryHelper.runTryExample;
    const late: string[] = [];
    // @ts-expect-error テストから読むための置き場
    window.__late = late;
    const x = run(
      document.getElementById("a")!,
      {
        html: '<button id="btn">押す</button>',
        css: "",
        js: 'document.getElementById("btn").addEventListener("click", function () { console.log("後から"); });',
      },
      { onLateOutput: (o: { logs: string[] }) => late.push(...o.logs) },
    );
    await x.result;
  });
  await page.frameLocator("#a iframe").locator("#btn").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __late: string[] }).__late)).toEqual(["後から"]);
});
