import { expect, test } from "@playwright/test";

// 動いているサーバー（本番・Preview・ローカルの next start）に向けた確認。ログインの要らない範囲だけを見る。
// E2E_BASE_URL が無いときは飛ばす（smoke.spec.ts と違い、ログイン用の E2E_EMAIL などは要らない）。
// 実行例: E2E_BASE_URL=http://localhost:3000 npx playwright test tests/browser/development.spec.ts --trace off
const baseURL = process.env.E2E_BASE_URL;

test.skip(!baseURL, "E2E_BASE_URL が無いので飛ばします");

test("未ログインで /development/plan を開くと /login に行く", async ({ page }) => {
  await page.goto(new URL("/development/plan", baseURL).toString());
  await expect(page).toHaveURL(/\/login/);
});

test("未ログインで /development/start を開くと /login に行く", async ({ page }) => {
  await page.goto(new URL("/development/start", baseURL).toString());
  await expect(page).toHaveURL(/\/login/);
});
