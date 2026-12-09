import { expect, test, type Frame, type Page } from "@playwright/test";
import { buildPreviewHtml } from "../../src/lib/project/preview";
import { loadProjectTemplate } from "../../src/lib/project/templates";
import { loadShiftAnswer } from "../helpers/shift-answer";
import { buildSrcdoc } from "../../src/lib/runner/srcdoc";

// シフト管理のメンター用の答え（templates/shift-app-answer）と、学習者に渡すひな形を、本物のブラウザ（Chromium）で確かめる。
// Supabase は使わない（お試しモード）。
// 1. codeship のプレビューと同じ組み立て（buildPreviewHtml → buildSrcdoc を sandbox の iframe の srcdoc に）
// 2. ひな形のファイルを、決まったオリジンのパスにそのまま配る（公開ページと同じ形）
const ORIGIN = "http://localhost:4391";
const SUPABASE_ESM = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
const PASS = "ひみつの合言葉をながくします123";
const NAME = "山田 花子";
const TYPES: Record<string, string> = { html: "text/html", css: "text/css", js: "text/javascript" };

/** CDN の supabase-js を偽物にする（ネットにつながない。お試しモードでは使わない） */
async function stubSupabase(page: Page) {
  await page.route(SUPABASE_ESM, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: 'export function createClient() { throw new Error("テストでは Supabase を使いません"); }',
    }),
  );
}

/** ひな形のファイルと、iframe を置く親ページを配る */
async function serveTemplate(page: Page) {
  const files = loadShiftAnswer();
  await stubSupabase(page);
  await page.route(`${ORIGIN}/**`, (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name === "parent.html") {
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><iframe sandbox="allow-scripts" src="/index.html" style="width:390px;height:800px;border:0"></iframe>',
      });
    }
    if (!(name in files)) return route.fulfill({ status: 404, body: "not found" });
    return route.fulfill({
      contentType: `${TYPES[name.split(".").pop() ?? ""]}; charset=utf-8`,
      // sandbox の iframe はオリジンを持たないので、モジュールの読みこみに CORS が要る
      headers: { "Access-Control-Allow-Origin": "*" },
      body: files[name],
    });
  });
}

/** codeship のプレビューと同じ組み立てで、sandbox="allow-scripts" の iframe に入れて、その frame を返す */
async function openPreview(page: Page, files: Record<string, string>, readySelector: string): Promise<Frame> {
  // crypto.subtle は安全なコンテキストでだけ使えるので、親は https にする（中身は route で返す）
  const parent = "https://codeship.test";
  await page.route(`${parent}/**`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>parent</title><div id=box></div>" }),
  );
  await page.goto(`${parent}/projects/1/edit`);
  const preview = buildPreviewHtml(files);
  expect(preview.missing).toEqual([]);
  const srcdoc = buildSrcdoc({ html: preview.html, css: "", js: "" }, "preview-run");
  await page.evaluate((srcdoc) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.style.cssText = "width:390px;height:800px;border:0";
    iframe.srcdoc = srcdoc;
    document.getElementById("box")!.appendChild(iframe);
  }, srcdoc);
  await expect(page.frameLocator("iframe").locator(readySelector)).toBeVisible();
  const frame = page.frames().find((f) => f !== page.mainFrame());
  if (!frame) throw new Error("iframe が見つかりません");
  return frame;
}

/** お試しモードで合言葉を決め、「山田 花子」とシフトを足して、一覧に出るのを確かめる */
async function addShiftInTrial(target: Page | Frame, { doubleTapSetup = false } = {}) {
  await expect(target.getByText("config.js に Supabase の URL とキーを書いてください")).toBeVisible();
  await target.getByRole("button", { name: "お試しモードで使う" }).click();
  await target.locator("#setup-pass1").fill("short");
  await target.locator("#setup-pass2").fill("short");
  await target.getByRole("button", { name: "合言葉を決める" }).click();
  await expect(target.getByText("合言葉は12文字以上にしてください")).toBeVisible();
  await target.locator("#setup-pass1").fill(PASS);
  await target.locator("#setup-pass2").fill(PASS);
  // 2回押しても、合言葉の設定は1回だけ（2回目は処理の途中なので無視される）
  await target.getByRole("button", { name: "合言葉を決める" }).click({ clickCount: doubleTapSetup ? 2 : 1 });
  await target.locator("#staff-name").fill(NAME);
  await target.getByRole("button", { name: "スタッフを足す" }).click();
  await expect(target.locator("#shift-staff option", { hasText: NAME })).toBeAttached();
  await target.locator("#shift-date").fill("2026-12-10");
  await target.locator("#shift-start").fill("09:00");
  await target.locator("#shift-end").fill("17:00");
  await target.getByRole("button", { name: "シフトを足す" }).click();
  const row = target.locator("#shift-table tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row.locator("td")).toHaveText(["2026-12-10", "09:00〜17:00", NAME]);
  await expect(target.locator("#message")).toHaveText("");
}

/** 横にスクロールしないこと */
async function expectNoHorizontalScroll(target: Page | Frame) {
  const overflow = await target.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** ブラウザの保存の中身を、1つの文字列にする（codeship の差しこむ代わりの localStorage でも使える length / key で読む） */
async function dumpStorage(target: Page | Frame) {
  return target.evaluate(() => {
    const lines: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? "";
      lines.push(`${k}=${localStorage.getItem(k)}`);
    }
    return lines.join("\n");
  });
}

test.describe("シフト管理（メンター用の答え）", () => {
  test.setTimeout(60_000);

  test("codeship のプレビュー（buildPreviewHtml → srcdoc）で、お試しモードで名前を足して一覧に出せる", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await stubSupabase(page);
    const frame = await openPreview(page, loadShiftAnswer(), "#trial-button");
    await addShiftInTrial(frame, { doubleTapSetup: true });
    await expectNoHorizontalScroll(frame);
    // 名前と合言葉は、プレビューの保存（codeship が差しこむ localStorage の代わり）に平文で入らない
    const stored = await dumpStorage(frame);
    expect(stored).toContain("v1.");
    expect(stored).not.toContain("山田");
    expect(stored).not.toContain(PASS);
    expect(errors).toEqual([]);
  });

  test("sandbox の iframe（オリジンなし）でも、お試しモードで名前を足して一覧に出せる", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await serveTemplate(page);
    await page.goto(`${ORIGIN}/parent.html`);
    const frame = page.frameLocator("iframe");
    await expect(frame.getByText("config.js に Supabase の URL とキーを書いてください")).toBeVisible();
    const inner = page.frames().find((f) => f.url().endsWith("/index.html"));
    if (!inner) throw new Error("iframe が見つかりません");
    await addShiftInTrial(inner);
    await expectNoHorizontalScroll(inner);
    expect(errors).toEqual([]);
  });

  test("公開ページの形（幅 390px）で動き、ブラウザには名前も合言葉も平文で残らない", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await serveTemplate(page);
    await page.goto(`${ORIGIN}/index.html`);
    await addShiftInTrial(page, { doubleTapSetup: true });
    await expectNoHorizontalScroll(page);
    const stored = await dumpStorage(page);
    expect(stored).toContain("shift-trial:");
    expect(stored).toContain("v1.");
    expect(stored).not.toContain("山田");
    expect(stored).not.toContain(PASS);

    // 読みこみ直すと合言葉を聞かれ、正しい合言葉で名前が戻る
    await page.reload();
    await page.getByRole("button", { name: "お試しモードで使う" }).click();
    await page.locator("#unlock-pass").fill("ちがう合言葉をながくします999");
    await page.getByRole("button", { name: "ひらく" }).click();
    await expect(page.getByText("合言葉が違います")).toBeVisible();
    await page.locator("#unlock-pass").fill(PASS);
    await page.getByRole("button", { name: "ひらく" }).click();
    await expect(page.locator("#shift-table td", { hasText: NAME })).toBeVisible();

    // ログアウトで最初の画面へ戻る
    await page.getByRole("button", { name: "ログアウト" }).click();
    await expect(page.getByRole("button", { name: "お試しモードで使う" })).toBeVisible();
  });
});

test("学習者に渡すシフトのひな形は、ネットなしでもプレビューでエラーなく開き、部品が使える", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  // ステップ1〜5はネットなしで動く: 親ページ以外への読みこみを数える（supabase-js の CDN も含む）
  const external: string[] = [];
  page.on("request", (r) => {
    if (!/^(https:\/\/codeship\.test\/|data:|about:)/.test(r.url())) external.push(r.url());
  });
  await page.route("https://cdn.jsdelivr.net/**", (route) => route.abort());
  const files = loadProjectTemplate("shift");
  // 学習者がステップ1で書きはじめたつもりで、import した部品が関数として見えるかを画面に出す
  files["app.js"] += '\ndocument.querySelector("main").append(" " + typeof setupWorkspace + " " + typeof createLocalBackend);\n';
  const frame = await openPreview(page, files, "h1");
  await expect(frame.locator("h1")).toHaveText("シフト管理");
  await expect(frame.locator("main")).toContainText("function function");
  await expectNoHorizontalScroll(frame);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
