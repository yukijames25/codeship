import { expect, test, type Frame, type Page } from "@playwright/test";
import { loadProjectTemplate } from "../../src/lib/project/templates";

// シフト管理のひな形を、本物のブラウザ（Chromium）で動かして確かめる。Supabase は使わない（お試しモード）。
// ひな形のファイルを、決まったオリジンのパスにそのまま配る（公開ページと同じ形）。
// TODO(Task 2 とつなぐとき): プレビューのほうも buildPreviewHtml の srcdoc で確かめる
const ORIGIN = "http://localhost:4391";
const SUPABASE_ESM = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
const PASS = "ひみつの合言葉をながくします123";
const NAME = "山田 花子";
const TYPES: Record<string, string> = { html: "text/html", css: "text/css", js: "text/javascript" };

/** ひな形のファイルと、iframe を置く親ページを配る。CDN の supabase-js は偽物にする（ネットにつながない） */
async function serveTemplate(page: Page) {
  const files = loadProjectTemplate("shift");
  await page.route(SUPABASE_ESM, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: 'export function createClient() { throw new Error("テストでは Supabase を使いません"); }',
    }),
  );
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

/** お試しモードで合言葉を決め、「山田 花子」とシフトを足して、一覧に出るのを確かめる */
async function addShiftInTrial(target: Page | Frame) {
  await expect(target.getByText("config.js に Supabase の URL とキーを書いてください")).toBeVisible();
  await target.getByRole("button", { name: "お試しモードで使う" }).click();
  await target.locator("#setup-pass1").fill("short");
  await target.locator("#setup-pass2").fill("short");
  await target.getByRole("button", { name: "合言葉を決める" }).click();
  await expect(target.getByText("合言葉は12文字以上にしてください")).toBeVisible();
  await target.locator("#setup-pass1").fill(PASS);
  await target.locator("#setup-pass2").fill(PASS);
  await target.getByRole("button", { name: "合言葉を決める" }).click();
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
}

/** 横にスクロールしないこと */
async function expectNoHorizontalScroll(target: Page | Frame) {
  const overflow = await target.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("シフト管理のひな形", () => {
  test.setTimeout(60_000);

  test("sandbox の iframe（プレビューと同じ制限）でも、お試しモードで名前を足して一覧に出せる", async ({ page }) => {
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
    await addShiftInTrial(page);
    await expectNoHorizontalScroll(page);
    const stored = await page.evaluate(() =>
      Object.keys(localStorage)
        .map((k) => `${k}=${localStorage.getItem(k)}`)
        .join("\n"),
    );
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
