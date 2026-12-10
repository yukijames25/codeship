import { describe, expect, test, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
// 環境変数が無い扱いにして、Supabase に触れずにフォームだけ出す
vi.mock("@/lib/supabase/env", () => ({ readSupabasePublicEnv: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));
vi.mock("@/app/login/login-form", () => ({ LoginForm: () => null }));

const { default: LoginPage } = await import("@/app/login/page");

describe("ログイン画面", () => {
  test("パスワードを忘れたときの行き先（メンターに再設定リンクをもらう）を案内する", async () => {
    const page = await LoginPage({ searchParams: Promise.resolve({}) });
    const t = JSON.stringify(page);
    expect(t).toContain("パスワードを忘れたときは、メンターに連絡してください。再設定用のリンクを送ってもらえます。");
  });
});
