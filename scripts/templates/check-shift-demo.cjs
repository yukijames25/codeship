/* eslint-disable @typescript-eslint/no-require-imports -- .cjs の確認スクリプトなので require を使う */
// シフト表の見本を、本物のブラウザ（Chromium）で動かして確かめるスクリプト。
// 使い方: npm run templates:check
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../../templates/shift-privacy");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const PASS = "ひみつの合言葉123";
const WRONG = "ちがう合言葉9999";

/** 静的ファイルを配る簡単なサーバーを立てる。 */
function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const file = path.join(ROOT, urlPath.endsWith("/") ? urlPath + "index.html" : urlPath);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

/** 条件が成り立たなければ Error を投げる。 */
function assert(cond, message) {
  if (!cond) throw new Error("失敗: " + message);
  console.log("ok: " + message);
}

/** localStorage の全値を文字列にして返す。 */
async function dumpStorage(page) {
  return page.evaluate(() => Object.keys(localStorage).map((k) => k + "=" + localStorage.getItem(k)).join("\n"));
}

/** 全体の流れを確かめる。 */
async function run(url) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    page.setDefaultTimeout(30000);
    await page.goto(url);
    await page.getByText("職場の合言葉を決めます").waitFor();
    await page.fill("#setup-pass1", "short");
    await page.fill("#setup-pass2", "short");
    await page.getByRole("button", { name: "はじめる" }).click();
    await page.getByText("合言葉は8文字以上にします").waitFor();
    assert(true, "短い合言葉は断られる");
    await page.fill("#setup-pass1", PASS);
    await page.fill("#setup-pass2", PASS);
    await page.getByRole("button", { name: "はじめる" }).click();
    await page.fill("#staff-name", "山田 花子");
    await page.getByRole("button", { name: "スタッフを足す" }).click();
    await page.locator("#shift-staff option", { hasText: "山田 花子" }).waitFor({ state: "attached" });
    await page.fill("#shift-date", "2026-12-10");
    await page.fill("#shift-start", "09:00");
    await page.fill("#shift-end", "17:00");
    await page.getByRole("button", { name: "シフトを足す" }).click();
    await page.locator("#shift-table td", { hasText: "山田 花子" }).waitFor();
    assert(true, "表に「山田 花子」が出る");

    const dump = await dumpStorage(page);
    assert(dump.length > 0, "localStorage に保存されている");
    assert(!dump.includes("山田"), "localStorage に「山田」が無い");
    assert(!dump.includes(PASS), "localStorage に合言葉が無い");
    assert(!page.url().includes(PASS), "URL に合言葉が無い");
    await page.getByRole("button", { name: "サーバーに入っている中身を見る" }).click();
    const shown = await page.locator("#server-view").innerText();
    assert(shown.includes("v1.") && !shown.includes("山田"), "中身の表示は暗号文だけ");

    await page.reload();
    await page.fill("#unlock-pass", WRONG);
    await page.getByRole("button", { name: "ひらく" }).click();
    await page.getByText("合言葉が違います").waitFor();
    assert(true, "違う合言葉は断られる");
    await page.fill("#unlock-pass", PASS);
    await page.getByRole("button", { name: "ひらく" }).click();
    await page.locator("#shift-table td", { hasText: "山田 花子" }).waitFor();
    assert(true, "正しい合言葉で表に出る");

    await page.setViewportSize({ width: 390, height: 800 });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    assert(wide, "390px で横スクロールしない");
  } finally {
    await browser.close();
  }
}

/** 入口。失敗したら exit 1。 */
async function main() {
  const server = await startServer();
  const url = `http://127.0.0.1:${server.address().port}/demo/index.html`;
  try {
    await run(url);
    console.log("すべて通りました");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    server.close();
  }
}

main();
