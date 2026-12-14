import { expect, test, type Page } from "@playwright/test";

// 動いているサーバー（本番・Preview・ローカルの next start）に向けた確認。
// E2E_BASE_URL が無いときは飛ばす（smoke.spec.ts と違い、ログイン用の E2E_EMAIL などは要らない）。
// ログインして使う確認は、開発期に進んだ学習者の E2E_DEV_EMAIL / E2E_DEV_PASSWORD があるときだけ行う
// （保存・レビューは押さない。学習者の版を増やさないため。触った企画の下書きは最後に元に戻す）。
// 実行例: E2E_BASE_URL=http://localhost:3000 npx playwright test tests/browser/development.spec.ts --trace off
const baseURL = process.env.E2E_BASE_URL;
const email = process.env.E2E_DEV_EMAIL;
const password = process.env.E2E_DEV_PASSWORD;

test.skip(!baseURL, "E2E_BASE_URL が無いので飛ばします");

test("未ログインで /development/plan を開くと /login に行く", async ({ page }) => {
  await page.goto(new URL("/development/plan", baseURL).toString());
  await expect(page).toHaveURL(/\/login/);
});

test("未ログインで /development/start を開くと /login に行く", async ({ page }) => {
  await page.goto(new URL("/development/start", baseURL).toString());
  await expect(page).toHaveURL(/\/login/);
});

/** 企画の下書きの key と値（無ければ value は null） */
async function planDrafts(page: Page): Promise<{ key: string; value: string | null }[]> {
  return page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith("codeship:phase-draft:") && k.endsWith(":plan"))
      .map((k) => ({ key: k, value: localStorage.getItem(k) })),
  );
}

test.describe("ログインして使う", () => {
  test.skip(!email || !password, "E2E_DEV_EMAIL / E2E_DEV_PASSWORD が無いので飛ばします");

  test.beforeEach(async ({ page }) => {
    await page.goto(new URL("/login", baseURL).toString());
    await page.getByLabel("メールアドレス").fill(email!);
    await page.getByLabel("パスワード").fill(password!);
    await page.getByRole("button", { name: "ログイン" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  });

  test("企画: 項目ごとの欄に書くと、まとめて書く形の本文の見出しの下に入り、読みこみ直すと下書きが戻る", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(new URL("/development/plan", baseURL).toString());
    const before = await planDrafts(page);
    try {
      const formButton = page.getByRole("button", { name: "項目ごとに書く" });
      // 閉じているフェーズは読み取り専用の「本文」だけで、切りかえのボタンが無い
      await expect(formButton.or(page.getByLabel("本文", { exact: true })).first()).toBeVisible({ timeout: 30_000 });
      if (!(await formButton.isVisible())) {
        test.skip(true, "企画のフェーズが閉じているので飛ばします");
      }
      if ((await formButton.getAttribute("aria-pressed")) !== "true") {
        test.skip(true, "保存版が項目ごとに分けられない形なので飛ばします");
      }

      const text = `E2E の確認 ${Date.now()}`;
      const problem = page.getByLabel("困りごと（一文で）", { exact: true });
      await problem.fill(text);
      await expect(page.getByText("保存していない変更があります")).toBeVisible();

      await page.getByRole("button", { name: "まとめて書く（今の形）" }).click();
      await expect(page.getByLabel("本文", { exact: true })).toHaveValue(
        new RegExp(`## 困りごと（一文で）\\n${text}`),
      );

      await formButton.click();
      await expect(problem).toHaveValue(text);

      // 下書きは 500ms 待ってから書かれるので、書かれたのを待ってから読みこみ直す
      await expect
        .poll(async () => (await planDrafts(page)).some((d) => d.value?.includes(text)))
        .toBe(true);
      await page.reload();
      await expect(page.getByText("保存していない下書きがあります")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByLabel("困りごと（一文で）", { exact: true })).toHaveValue(text);
    } finally {
      // 企画の下書きを、始める前の形に戻す（ほかのフェーズの下書きには触らない）
      await page.evaluate((saved) => {
        for (const k of Object.keys(localStorage)) {
          if (k.startsWith("codeship:phase-draft:") && k.endsWith(":plan") && !saved.some((d) => d.key === k)) {
            localStorage.removeItem(k);
          }
        }
        for (const d of saved) if (d.value !== null) localStorage.setItem(d.key, d.value);
      }, before);
    }
  });
});
