import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { loadShiftAnswer } from "../helpers/shift-answer";

// シフト管理のメンター用の答え（templates/shift-app-answer）が、Supabase のログイン（ガイドの「Supabase でログインする」）で動くことを確かめる。
// supabase-js は、ブラウザの中の偽物（tests/helpers/fake-supabase.mjs）に差しかえる。ネットも API キーも使わない。
const ORIGIN = "http://localhost:4391";
const SUPABASE_ESM = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
const FAKE_ESM = readFileSync(path.join(process.cwd(), "tests/helpers/fake-supabase.mjs"), "utf8");
const CONFIG_JS = 'export const SUPABASE_URL = "https://fake.supabase.test";\nexport const SUPABASE_ANON_KEY = "fake-anon-key";\n';
const TYPES: Record<string, string> = { html: "text/html", css: "text/css", js: "text/javascript" };
const LOGIN_PASS = "test-pass-1234";
const PASS = "ひみつの合言葉をながくします123";
const NAME = "山田 花子";
const NAME2 = "佐藤 次郎";
/** templates/shift-privacy/supabase-backend.js の MESSAGES.denied と同じ文 */
const DENIED = "しめきりを過ぎているか、受付の期間の外か、自分のシフトではありません";
/** templates/shift-privacy/supabase-backend.js の MESSAGES.old と同じ文 */
const OLD_DB = "データベースの準備が古いです。Yuki に知らせてください";

type FakeWindow = {
  __fakeSupabaseDump: () => unknown;
  __fakeSupabaseAddMember: (email: string, workspaceId: string) => unknown;
  __fakeSupabaseSetNow: (iso: string | null) => void;
};
type FakeDb = {
  workspaces: { id: string }[];
  staff: { name_enc: string }[];
  shifts: { date: string; status: string; edited: boolean; start_time: string; end_time: string }[];
};

/** 日本時間の今日から days 日あとの日付（"YYYY-MM-DD"） */
function jstDay(days: number): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000 + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 一覧の label の日付の部分（"1/5(火)"） */
function dayLabel(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}(${"日月火水木金土"[new Date(`${date}T00:00:00Z`).getUTCDay()]})`;
}

/** 答えのファイルを配り（config.js は偽の URL とキー）、CDN の supabase-js を偽物にする */
async function serveWithFakeSupabase(page: Page, fake = FAKE_ESM) {
  const files: Record<string, string> = { ...loadShiftAnswer(), "config.js": CONFIG_JS };
  await page.route(SUPABASE_ESM, (route) =>
    route.fulfill({ contentType: "text/javascript; charset=utf-8", headers: { "Access-Control-Allow-Origin": "*" }, body: fake }),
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

/** 店長としてログインし、合言葉を決める */
async function managerSetup(page: Page) {
  await login(page, "manager@example.test");
  await expect(page.locator("#setup-screen")).toBeVisible();
  await page.locator("#setup-pass1").fill(PASS);
  await page.locator("#setup-pass2").fill(PASS);
  await page.locator("#setup-button").click();
}

async function logout(page: Page) {
  await page.locator("#logout-button").click();
  await expect(page.locator("#login-screen")).toBeVisible();
}

async function unlockWith(page: Page, email: string) {
  await login(page, email);
  await expect(page.locator("#unlock-screen")).toBeVisible();
  await page.locator("#unlock-pass").fill(PASS);
  await page.locator("#unlock-button").click();
  await expect(page.locator("#main-screen")).toBeVisible();
}

const dump = (page: Page) => page.evaluate(() => (window as unknown as FakeWindow).__fakeSupabaseDump()) as Promise<FakeDb>;

test.describe("シフト管理（メンター用の答え）× Supabase ログイン（偽物）", () => {
  test.setTimeout(60_000);

  test("店長が名前と期間を作り、スタッフは自分の名前をえらんで自分の分だけ入れ、しめきりのあとは断られ、店長は削れる", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await serveWithFakeSupabase(page);
    await page.goto(`${ORIGIN}/index.html`);
    const msg = page.locator("#message");

    // パスワードを間違えると、メッセージが出て、ボタンはまた押せる
    await expect(page.locator("#login-screen")).toBeVisible();
    await login(page, "manager@example.test", "まちがい");
    await expect(msg).toContainText("違い");
    await expect(page.locator("#login-button")).toBeEnabled();

    // 店長: 合言葉・名前2人・期間（あしたから14日、しめきり あした）
    await managerSetup(page);
    await expect(page.locator("#manager-section")).toBeVisible();
    // 本番では、お試しの切りかえの行は出ない
    await expect(page.locator("#trial-row")).toBeHidden();
    for (const name of [NAME, NAME2]) {
      await page.locator("#staff-name").fill(name);
      await page.locator("#staff-button").click();
      await expect(page.locator("#shift-staff option", { hasText: name })).toBeAttached();
    }
    await page.locator("#period-start").fill(jstDay(1));
    await page.locator("#period-end").fill(jstDay(14));
    await page.locator("#period-deadline").fill(jstDay(1));
    await page.locator("#period-add-button").click();
    await expect(page.locator("#period-select option")).toHaveCount(1);
    await expect(msg).toHaveText("");
    const db = await dump(page);
    expect(db.workspaces).toHaveLength(1);

    // スタッフは、追加される前は職場が見えず、合言葉の設定画面になる
    await logout(page);
    await login(page, "staff@example.test");
    await expect(page.locator("#setup-screen")).toBeVisible();
    await logout(page);

    // メンターが追加すると、同じ合言葉で開ける。「店長」のボタンは見えず、名前をえらぶ欄が出る
    await page.evaluate(([id]) => (window as unknown as FakeWindow).__fakeSupabaseAddMember("staff@example.test", id), [db.workspaces[0].id]);
    await unlockWith(page, "staff@example.test");
    await expect(page.locator("#tab-manager")).toBeHidden();
    await expect(page.locator("#manager-section")).toBeHidden();
    await expect(page.locator("#trial-row")).toBeHidden();
    await expect(page.locator("#claim-box")).toBeVisible();
    await page.locator("#claim-select").selectOption({ label: NAME });
    await page.locator("#claim-button").click();
    await expect(page.locator("#claim-box")).toBeHidden();
    await expect(msg).toHaveText("");

    // 自分の分を足せる
    for (const day of [2, 4]) {
      await page.locator("#my-date").fill(jstDay(day));
      await page.locator("#my-start").fill("09:00");
      await page.locator("#my-end").fill("17:00");
      await page.locator("#my-button").click();
      await expect(page.locator("#my-list li", { hasText: dayLabel(jstDay(day)) })).toHaveCount(1);
      await expect(msg).toHaveText("");
    }
    await page.locator("#tab-all").click();
    await expect(page.locator("#board-table tbody tr", { hasText: dayLabel(jstDay(2)) }).locator("td").nth(1)).toHaveText(
      `${NAME} 09:00〜17:00`,
    );

    // サーバーの時計を、しめきりの次の日（日本時間の昼）にすると、足すと断られる
    await page.evaluate((iso) => (window as unknown as FakeWindow).__fakeSupabaseSetNow(iso), `${jstDay(2)}T03:00:00Z`);
    await page.locator("#tab-me").click();
    await page.locator("#my-date").fill(jstDay(6));
    await page.locator("#my-start").fill("09:00");
    await page.locator("#my-end").fill("17:00");
    await page.locator("#my-button").click();
    await expect(msg).toHaveText(DENIED);
    await expect(page.locator("#my-list li")).toHaveCount(2);

    // 店長は、しめきりのあとも外せる・時間を変えられる
    await logout(page);
    await unlockWith(page, "manager@example.test");
    await expect(page.locator("#manager-section")).toBeVisible();
    await page.locator("#trim-select").selectOption({ label: `${dayLabel(jstDay(2))} 09:00〜17:00 ${NAME}` });
    await page.locator("#cut-button").click();
    await expect(msg).toHaveText("");
    await expect(page.locator("#shift-table tbody tr", { hasText: dayLabel(jstDay(2)) }).locator("td").nth(1)).toHaveText("外した");
    await page.locator("#trim-select").selectOption({ label: `${dayLabel(jstDay(4))} 09:00〜17:00 ${NAME}` });
    await page.locator("#trim-start").fill("10:00");
    await page.locator("#trim-end").fill("15:00");
    await page.locator("#time-button").click();
    await expect(msg).toHaveText("");
    await expect(page.locator("#shift-table tbody tr", { hasText: dayLabel(jstDay(4)) }).locator("td")).toHaveText([
      `${dayLabel(jstDay(4))} 10:00〜15:00 ${NAME}`,
      "時間を変えた",
    ]);

    // DB（偽物）には、名前は暗号文（v1.）だけで入り、平文の名前も合言葉も入らない
    const after = await dump(page);
    expect(after.staff).toHaveLength(2);
    for (const s of after.staff) expect(s.name_enc.startsWith("v1.")).toBe(true);
    expect(after.shifts.map((s) => [s.date, s.status, s.edited])).toEqual(
      expect.arrayContaining([
        [jstDay(2), "cut", false],
        [jstDay(4), "active", true],
      ]),
    );
    const text = JSON.stringify(after);
    for (const word of ["山田", "佐藤", "花子", "次郎", PASS]) expect(text).not.toContain(word);

    // スタッフには「店長が外しました」「店長が時間を変えました」と出る
    await logout(page);
    await unlockWith(page, "staff@example.test");
    await expect(page.locator("#my-list li", { hasText: dayLabel(jstDay(2)) })).toContainText("店長が外しました");
    await expect(page.locator("#my-list li", { hasText: dayLabel(jstDay(4)) })).toContainText("店長が時間を変えました");

    await logout(page);
    expect(errors).toEqual([]);
  });

  test("get_me の無い古いデータベースでは「データベースの準備が古いです」と出る", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // RPC の get_me を消した偽物（upgrade-002 を流す前の DB）
    const oldFake = FAKE_ESM.replace("  get_me(c, a) {", "  get_me_removed(c, a) {");
    expect(oldFake).not.toBe(FAKE_ESM);
    await serveWithFakeSupabase(page, oldFake);
    await page.goto(`${ORIGIN}/index.html`);
    await managerSetup(page);
    await expect(page.locator("#message")).toHaveText(OLD_DB);
    await expect(page.locator("#setup-button")).toBeEnabled();
    expect(errors).toEqual([]);
  });
});
