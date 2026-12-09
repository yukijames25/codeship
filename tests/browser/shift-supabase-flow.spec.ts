import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { loadShiftAnswer } from "../helpers/shift-answer";

// シフト管理のメンター用の答え（templates/shift-app-answer）が、Supabase のログイン（ガイドのステップ6）で動くことを確かめる。
// supabase-js は、ブラウザの中の偽物（tests/helpers/fake-supabase.mjs）に差しかえる。ネットも API キーも使わない。
const ORIGIN = "http://localhost:4391";
const SUPABASE_ESM = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
const FAKE_ESM = readFileSync(path.join(process.cwd(), "tests/helpers/fake-supabase.mjs"), "utf8");
const CONFIG_JS = 'export const SUPABASE_URL = "https://fake.supabase.test";\nexport const SUPABASE_ANON_KEY = "fake-anon-key";\n';
const TYPES: Record<string, string> = { html: "text/html", css: "text/css", js: "text/javascript" };
const LOGIN_PASS = "test-pass-1234";
const PASS = "ひみつの合言葉をながくします123";
const NAME = "山田 花子";

type FakeWindow = {
  __fakeSupabaseDump: () => unknown;
  __fakeSupabaseAddMember: (email: string, workspaceId: string) => unknown;
};
type FakeDb = { workspaces: { id: string }[]; staff: { name_enc: string }[] };

/** 答えのファイルを配り（config.js は偽の URL とキー）、CDN の supabase-js を偽物にする */
async function serveWithFakeSupabase(page: Page) {
  const files: Record<string, string> = { ...loadShiftAnswer(), "config.js": CONFIG_JS };
  await page.route(SUPABASE_ESM, (route) =>
    route.fulfill({ contentType: "text/javascript; charset=utf-8", headers: { "Access-Control-Allow-Origin": "*" }, body: FAKE_ESM }),
  );
  await page.route(`${ORIGIN}/**`, (route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || "index.html";
    if (!(name in files)) return route.fulfill({ status: 404, body: "not found" });
    return route.fulfill({
      contentType: `${TYPES[name.split(".").pop() ?? ""]}; charset=utf-8`,
      body: files[name],
    });
  });
}

async function login(page: Page, email: string, password = LOGIN_PASS) {
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(password);
  await page.locator("#login-button").click();
}

const dump = (page: Page) => page.evaluate(() => (window as unknown as FakeWindow).__fakeSupabaseDump()) as Promise<FakeDb>;

test.describe("シフト管理（メンター用の答え）× Supabase ログイン（偽物）", () => {
  test.setTimeout(60_000);

  test("店長がログインして合言葉・スタッフ・シフトを足し、スタッフが追加後に同じシフトを見られる", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await serveWithFakeSupabase(page);
    await page.goto(`${ORIGIN}/index.html`);

    // パスワードを間違えると、メッセージが出て、ボタンはまた押せる
    await expect(page.locator("#login-screen")).toBeVisible();
    await login(page, "manager@example.test", "まちがい");
    await expect(page.locator("#message")).toContainText("違い");
    await expect(page.locator("#login-button")).toBeEnabled();

    // 店長: 合言葉を決める
    await login(page, "manager@example.test");
    await expect(page.locator("#setup-screen")).toBeVisible();
    await page.locator("#setup-pass1").fill(PASS);
    await page.locator("#setup-pass2").fill(PASS);
    await page.locator("#setup-button").click();
    await expect(page.locator("#main-screen")).toBeVisible();

    // スタッフとシフトを足す
    await page.locator("#staff-name").fill(NAME);
    await page.locator("#staff-button").click();
    await expect(page.locator("#shift-staff option", { hasText: NAME })).toBeAttached();
    await page.locator("#shift-date").fill("2026-12-10");
    await page.locator("#shift-start").fill("09:00");
    await page.locator("#shift-end").fill("17:00");
    await page.locator("#shift-button").click();
    const row = page.locator("#shift-table tbody tr");
    await expect(row).toHaveCount(1);
    await expect(row.locator("td")).toHaveText(["2026-12-10", "09:00〜17:00", NAME]);

    // DB（偽物）には、ワークスペースが1つ、名前は暗号文（v1.）で入り、平文は入らない
    const db = await dump(page);
    expect(db.workspaces).toHaveLength(1);
    expect(db.staff).toHaveLength(1);
    expect(db.staff[0].name_enc.startsWith("v1.")).toBe(true);
    expect(JSON.stringify(db)).not.toContain("山田");
    expect(JSON.stringify(db)).not.toContain(PASS);

    // スタッフは、追加される前はワークスペースが見えず、合言葉の設定画面になる
    await page.locator("#logout-button").click();
    await expect(page.locator("#login-screen")).toBeVisible();
    await login(page, "staff@example.test");
    await expect(page.locator("#setup-screen")).toBeVisible();
    await page.locator("#logout-button").click();
    await expect(page.locator("#login-screen")).toBeVisible();

    // メンターが追加すると、同じ合言葉で開いて、同じシフトが見える
    await page.evaluate(([id]) => (window as unknown as FakeWindow).__fakeSupabaseAddMember("staff@example.test", id), [db.workspaces[0].id]);
    await login(page, "staff@example.test");
    await expect(page.locator("#unlock-screen")).toBeVisible();
    await page.locator("#unlock-pass").fill(PASS);
    await page.locator("#unlock-button").click();
    await expect(row).toHaveCount(1);
    await expect(row.locator("td")).toHaveText(["2026-12-10", "09:00〜17:00", NAME]);

    // ログアウトでログイン画面へ戻る
    await page.locator("#logout-button").click();
    await expect(page.locator("#login-screen")).toBeVisible();
    expect(errors).toEqual([]);
  });
});
