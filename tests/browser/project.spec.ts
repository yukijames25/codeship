import { expect, test } from "@playwright/test";

// 実装の画面（/development/project）の確認。動いているサーバーに向けて流す。E2E_BASE_URL が無いときは飛ばす。
// ログインして使う確認は、開発期に進んだ学習者の E2E_DEV_EMAIL / E2E_DEV_PASSWORD があるときだけ行う
// （書きかけ・版・公開を実際に書きかえるので、本番の学習者のアカウントでは流さない）。
// 実行例: E2E_BASE_URL=http://localhost:3000 E2E_DEV_EMAIL=... E2E_DEV_PASSWORD=... \
//   npx playwright test tests/browser/project.spec.ts --trace off
const baseURL = process.env.E2E_BASE_URL;
const email = process.env.E2E_DEV_EMAIL;
const password = process.env.E2E_DEV_PASSWORD;

test.skip(!baseURL, "E2E_BASE_URL が無いので飛ばします");

test("未ログインで /development/project を開くと /login に行く", async ({ page }) => {
  await page.goto(new URL("/development/project", baseURL).toString());
  await expect(page).toHaveURL(/\/login/);
});

test.describe("ログインして使う", () => {
  test.skip(!email || !password, "E2E_DEV_EMAIL / E2E_DEV_PASSWORD が無いので飛ばします");

  test.beforeEach(async ({ page }) => {
    await page.goto(new URL("/login", baseURL).toString());
    await page.getByLabel("メールアドレス").fill(email!);
    await page.getByLabel("パスワード").fill(password!);
    await page.getByRole("button", { name: "ログイン" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  });

  test("書いて自動保存され、プレビューに出て、版を保存できる", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(new URL("/development/project", baseURL).toString());
    // プロジェクトがまだ無ければ、空から始める
    const startEmpty = page.getByRole("button", { name: "空で始める" });
    if (await startEmpty.isVisible()) {
      await startEmpty.click();
    }
    await expect(page.getByRole("heading", { name: /コード:/ })).toBeVisible({ timeout: 30_000 });

    const marker = `e2e-${Date.now()}`;
    await page.getByRole("button", { name: "index.html" }).first().click();
    await page.locator(".cm-content").click();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A");
    await page.keyboard.insertText(`<!doctype html><html><body><h1>${marker}</h1></body></html>`);
    await expect(page.getByText(/保存しました（/)).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: /^(実行|もう一度実行)$/ }).click();
    await expect(page.frameLocator('iframe[title="実行結果"]').getByRole("heading", { name: marker })).toBeVisible({
      timeout: 30_000,
    });

    await page.getByLabel("ひとこと（なくてもかまいません）").fill(marker);
    await page.getByRole("button", { name: "保存（版にする）" }).click();
    await expect(page.getByText("版を保存しました")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("region", { name: "プレビューの画面" })).toBeVisible();
    await expect(page.getByText(marker, { exact: true })).toBeVisible({ timeout: 30_000 });

    // 再読みこみしても書きかけが残っている
    await page.reload();
    await expect(page.locator(".cm-content")).toContainText(marker, { timeout: 30_000 });
  });

  test("スマホの幅でも横にはみ出さない", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(new URL("/development/project", baseURL).toString());
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
