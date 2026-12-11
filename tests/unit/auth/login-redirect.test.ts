import { beforeEach, describe, expect, test, vi } from "vitest";

const signInWithPassword = vi.fn();
const getClaims = vi.fn();
const single = vi.fn();
const from = vi.fn(() => ({ select: () => ({ eq: () => ({ single }) }) }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { signInWithPassword, getClaims }, from }),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/config/mfa", () => ({ MENTOR_MFA_POLICY: "required" }));

const { login } = await import("@/app/login/actions");

const VERIFIED = [{ id: "factor-1", factor_type: "totp", status: "verified" }];

function form(): FormData {
  const fd = new FormData();
  fd.set("email", "mentor@example.test");
  fd.set("password", "password-for-test");
  return fd;
}

function signsIn(opts: { role: "learner" | "mentor" | null; factors?: typeof VERIFIED; aal?: "aal1" | "aal2" }) {
  signInWithPassword.mockResolvedValue({
    data: { user: { id: "user-1", email: "mentor@example.test", factors: opts.factors ?? [] }, session: {} },
    error: null,
  });
  single.mockResolvedValue(
    opts.role ? { data: { role: opts.role }, error: null } : { data: null, error: { message: "no row" } },
  );
  getClaims.mockResolvedValue({ data: { claims: { aal: opts.aal ?? "aal1" } }, error: null });
}

beforeEach(() => {
  signInWithPassword.mockReset();
  getClaims.mockReset();
  single.mockReset();
  redirect.mockClear();
});

describe("ログイン後の行き先", () => {
  test("メンター・認証アプリあり・aal1 → 確認の画面", async () => {
    signsIn({ role: "mentor", factors: VERIFIED });
    await expect(login({ message: null }, form())).rejects.toThrow("REDIRECT:/mentor/mfa/verify");
  });

  test("メンター・認証アプリなし → 登録の画面", async () => {
    signsIn({ role: "mentor", factors: [] });
    await expect(login({ message: null }, form())).rejects.toThrow("REDIRECT:/mentor/mfa/setup");
  });

  test("メンター・aal2 → /mentor", async () => {
    signsIn({ role: "mentor", factors: VERIFIED, aal: "aal2" });
    await expect(login({ message: null }, form())).rejects.toThrow(/^REDIRECT:\/mentor$/);
  });

  test("学習者 → /", async () => {
    signsIn({ role: "learner", factors: [] });
    await expect(login({ message: null }, form())).rejects.toThrow(/^REDIRECT:\/$/);
  });

  test("役割が読めない → /（これまでどおり）", async () => {
    signsIn({ role: null });
    await expect(login({ message: null }, form())).rejects.toThrow(/^REDIRECT:\/$/);
  });

  test("パスワードがちがう → redirect しない", async () => {
    signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: "Invalid login credentials", code: "invalid_credentials", status: 400 },
    });
    const res = await login({ message: null }, form());
    expect(res.message).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });
});
