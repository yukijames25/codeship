import { beforeEach, describe, expect, test, vi } from "vitest";

const getUser = vi.fn();
const getClaims = vi.fn();
const updateUser = vi.fn();
const single = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser, getClaims, updateUser },
    from: () => ({ select: () => ({ eq: () => ({ single }) }) }),
  }),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/app/auth/set-password/set-password-form", () => ({ SetPasswordForm: () => null }));

const { setPassword } = await import("@/app/auth/set-password/actions");
const { default: SetPasswordPage } = await import("@/app/auth/set-password/page");

const VERIFY_URL = "/mentor/mfa/verify?next=%2Fauth%2Fset-password";
const TRY_LATER = "パスワードを設定できませんでした。時間をおいてもう一度お試しください";

type Factor = { id: string; factor_type: string; status: string };

function signedIn(role: "mentor" | "learner", factors: Factor[], aal: "aal1" | "aal2") {
  getUser.mockResolvedValue({
    data: { user: { id: "user-1", email: "someone@example.test", factors } },
    error: null,
  });
  single.mockResolvedValue({ data: { role }, error: null });
  getClaims.mockResolvedValue({ data: { claims: { aal } }, error: null });
}

const VERIFIED: Factor = { id: "f1", factor_type: "totp", status: "verified" };

function form(): FormData {
  const fd = new FormData();
  fd.set("password", "new-password-1");
  fd.set("confirm", "new-password-1");
  return fd;
}

beforeEach(() => {
  getUser.mockReset();
  getClaims.mockReset();
  updateUser.mockReset();
  single.mockReset();
  redirect.mockClear();
  updateUser.mockResolvedValue({ data: {}, error: null });
});

describe("setPassword と二段階認証", () => {
  test("メンター・認証アプリあり・aal1 → コードの確認へ。updateUser は呼ばない", async () => {
    signedIn("mentor", [VERIFIED], "aal1");
    await expect(setPassword({ message: null }, form())).rejects.toThrow(`REDIRECT:${VERIFY_URL}`);
    expect(updateUser).not.toHaveBeenCalled();
  });

  test("メンター・aal2 → updateUser を呼ぶ", async () => {
    signedIn("mentor", [VERIFIED], "aal2");
    await expect(setPassword({ message: null }, form())).rejects.toThrow("REDIRECT:/");
    expect(updateUser).toHaveBeenCalledWith({ password: "new-password-1" });
  });

  test("メンター・認証アプリなし → updateUser を呼ぶ", async () => {
    signedIn("mentor", [], "aal1");
    await expect(setPassword({ message: null }, form())).rejects.toThrow("REDIRECT:/");
    expect(updateUser).toHaveBeenCalledTimes(1);
  });

  test("メンター・未確認の認証アプリだけ → updateUser を呼ぶ", async () => {
    signedIn("mentor", [{ id: "u1", factor_type: "totp", status: "unverified" }], "aal1");
    await expect(setPassword({ message: null }, form())).rejects.toThrow("REDIRECT:/");
    expect(updateUser).toHaveBeenCalledTimes(1);
  });

  test("学習者 → updateUser を呼ぶ", async () => {
    signedIn("learner", [VERIFIED], "aal1");
    await expect(setPassword({ message: null }, form())).rejects.toThrow("REDIRECT:/");
    expect(updateUser).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalledWith(VERIFY_URL);
  });

  test("役割が読めない → updateUser も redirect もせず「時間をおいて」", async () => {
    signedIn("mentor", [VERIFIED], "aal1");
    single.mockResolvedValue({ data: null, error: { message: "db down" } });
    const res = await setPassword({ message: null }, form());
    expect(res.message).toBe(TRY_LATER);
    expect(updateUser).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  test("claims が読めない → updateUser を呼ばず「時間をおいて」", async () => {
    signedIn("mentor", [VERIFIED], "aal1");
    getClaims.mockResolvedValue({ data: null, error: { message: "bad jwt" } });
    const res = await setPassword({ message: null }, form());
    expect(res.message).toBe(TRY_LATER);
    expect(updateUser).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  test("updateUser のエラーは今と同じ文", async () => {
    signedIn("mentor", [VERIFIED], "aal2");
    updateUser.mockResolvedValue({ data: null, error: { code: "insufficient_aal", message: "x" } });
    const res = await setPassword({ message: null }, form());
    expect(res.message).toBe("パスワードを設定できませんでした。別のパスワードでもう一度お試しください");
  });

  test("入力がまちがっていれば、Supabase に触れない", async () => {
    const fd = new FormData();
    fd.set("password", "short");
    fd.set("confirm", "short");
    const res = await setPassword({ message: null }, fd);
    expect(res.message).toBe("パスワードは8文字以上にしてください");
    expect(getUser).not.toHaveBeenCalled();
  });
});

describe("set-password のページと二段階認証", () => {
  test("メンター・認証アプリあり・aal1 → 開いたときにコードの確認へ", async () => {
    signedIn("mentor", [VERIFIED], "aal1");
    await expect(SetPasswordPage()).rejects.toThrow(`REDIRECT:${VERIFY_URL}`);
  });

  test("メンター・aal2 → ページを出す", async () => {
    signedIn("mentor", [VERIFIED], "aal2");
    const page = await SetPasswordPage();
    expect(JSON.stringify(page)).toContain("パスワードの設定");
  });

  test("学習者 → ページを出す", async () => {
    signedIn("learner", [], "aal1");
    const page = await SetPasswordPage();
    expect(JSON.stringify(page)).toContain("パスワードの設定");
  });

  test("役割が読めない → ページは出す（止めるのは action）", async () => {
    signedIn("mentor", [VERIFIED], "aal1");
    single.mockResolvedValue({ data: null, error: { message: "db down" } });
    const page = await SetPasswordPage();
    expect(JSON.stringify(page)).toContain("パスワードの設定");
    expect(redirect).not.toHaveBeenCalled();
  });

  test("未ログイン → /login", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(SetPasswordPage()).rejects.toThrow("REDIRECT:/login");
  });
});
