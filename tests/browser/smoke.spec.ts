import { expect, test } from "@playwright/test";

// 本番（または Preview）に向けた通し確認。
// E2E_BASE_URL が無いときは playwright.config.ts の testIgnore で対象外になる（スキップを決めるのは E2E_BASE_URL だけ）。
// E2E_EMAIL / E2E_PASSWORD が足りないときは、下で分かりやすいエラーにする。
// 実行例: E2E_BASE_URL=https://... E2E_EMAIL=... E2E_PASSWORD=... npx playwright test tests/browser/smoke.spec.ts
const baseURL = process.env.E2E_BASE_URL;
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

const CODE = "for(let i=1;i<=10;i++){console.log(i)}";

test("ログイン → 解説ページ → 課題一覧 → js-01-loop を解いて提出し、暫定 20/20点が出る", async ({ page }) => {
  test.setTimeout(120_000);
  if (!baseURL || !email || !password) {
    throw new Error("E2E_BASE_URL, E2E_EMAIL, E2E_PASSWORD をすべて設定してください");
  }

  // ログイン
  await page.goto(new URL("/login", baseURL).toString());
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  // 解説ページ → 「動かしてみる」で出力が出る
  await page.goto(new URL("/lessons/day0-what-is-programming", baseURL).toString());
  await page.getByRole("button", { name: "動かしてみる" }).first().click();
  await expect(page.locator("[data-try-example] pre").first()).toContainText("ページの準備ができました", {
    timeout: 30_000,
  });

  // 課題一覧 → js-01-loop
  await page.goto(new URL("/assignments", baseURL).toString());
  await expect(page.getByRole("heading", { name: "課題", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: /1から10までを表示する/ }).click();
  await expect(page).toHaveURL(/\/assignments\/js-01-loop$/);

  // JS タブにコードを入力
  await page.getByRole("tab", { name: "JS" }).click();
  const editor = page.getByRole("tabpanel", { name: "JS" }).locator(".cm-content");
  await editor.click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A");
  await page.keyboard.insertText(CODE);

  // 実行 → 出力を確認
  await page.getByRole("button", { name: "実行", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("10", { timeout: 30_000 });

  // 考察を書いて提出
  await page.getByLabel(/^考察/).fill("繰り返しを使って、1から10まで順に表示できました。");
  await page.getByRole("button", { name: "提出", exact: true }).click();

  await expect(page.getByRole("heading", { name: /暫定 20\/20点/ })).toBeVisible({ timeout: 60_000 });
});

test("ログインしていないとき /mentor はログインへ送られる", async ({ page }) => {
  if (!baseURL) throw new Error("E2E_BASE_URL を設定してください");
  await page.goto(new URL("/mentor", baseURL).toString());
  await expect(page).toHaveURL(/\/login/);
});

test("ログインしていないとき /mentor/examples/shift（作例）はログインへ送られる", async ({ page }) => {
  if (!baseURL) throw new Error("E2E_BASE_URL を設定してください");
  await page.goto(new URL("/mentor/examples/shift", baseURL).toString());
  await expect(page).toHaveURL(/\/login/);
});
