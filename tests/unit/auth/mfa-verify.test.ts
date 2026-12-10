import { beforeEach, describe, expect, test, vi } from "vitest";

const challenge = vi.fn();
const verify = vi.fn();
const requireMentorSignedIn = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { mfa: { challenge, verify } } }),
}));
vi.mock("@/lib/auth", () => ({ requireMentorSignedIn }));
vi.mock("next/navigation", () => ({ redirect }));

const { verifyTotp } = await import("@/app/mentor/mfa/verify/actions");
const { isSixDigits } = await import("@/lib/mfa");

const FACTORS = [
  { id: "unverified-1", factor_type: "totp", status: "unverified" },
  { id: "first", factor_type: "totp", status: "verified" },
  { id: "second", factor_type: "totp", status: "verified" },
];

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  challenge.mockReset();
  verify.mockReset();
  redirect.mockClear();
  requireMentorSignedIn.mockReset();
  requireMentorSignedIn.mockResolvedValue({
    userId: "user-1",
    profile: { role: "mentor" },
    user: { id: "user-1", email: "mentor@example.test", factors: FACTORS },
  });
  challenge.mockResolvedValue({ data: { id: "challenge-1", type: "totp", expires_at: 0 }, error: null });
  verify.mockResolvedValue({ data: { access_token: "t" }, error: null });
});

describe("isSixDigits", () => {
  test.each([
    ["123456", true],
    ["000000", true],
    ["12345", false],
    ["1234567", false],
    ["abcdef", false],
    ["12 456", false],
    ["１２３４５６", false],
    ["", false],
  ])("%j → %s", (code, ok) => {
    expect(isSixDigits(code)).toBe(ok);
  });
});

describe("verifyTotp", () => {
  test("6 けたでないときは challenge を呼ばない", async () => {
    const res = await verifyTotp({ message: null }, form({ factorId: "first", code: "12345", next: "/mentor" }));
    expect(res.message).toBe("6けたの数字を入れてください。");
    expect(challenge).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });

  test("知らない factorId は使わず、最初の確認ずみを使う", async () => {
    await expect(
      verifyTotp({ message: null }, form({ factorId: "unverified-1", code: "123456", next: "/mentor" })),
    ).rejects.toThrow(/REDIRECT:/);
    expect(challenge).toHaveBeenCalledWith({ factorId: "first" });
    expect(verify).toHaveBeenCalledWith({ factorId: "first", challengeId: "challenge-1", code: "123456" });
  });

  test("えらんだ確認ずみの factorId を使う", async () => {
    await expect(
      verifyTotp({ message: null }, form({ factorId: "second", code: "123456", next: "/mentor" })),
    ).rejects.toThrow(/REDIRECT:/);
    expect(challenge).toHaveBeenCalledWith({ factorId: "second" });
  });

  test("verify がエラーならまちがいのメッセージ", async () => {
    verify.mockResolvedValue({ data: null, error: { message: "Invalid TOTP code entered" } });
    const res = await verifyTotp({ message: null }, form({ factorId: "first", code: "123456", next: "/mentor" }));
    expect(res.message).toBe("数字がちがうか、時間がすぎました。アプリの新しい数字を入れてください。");
    expect(redirect).not.toHaveBeenCalled();
  });

  test("成功・next=/auth/set-password なら /auth/set-password へ", async () => {
    await expect(
      verifyTotp({ message: null }, form({ factorId: "first", code: "123456", next: "/auth/set-password" })),
    ).rejects.toThrow("REDIRECT:/auth/set-password");
    expect(redirect).toHaveBeenCalledWith("/auth/set-password");
  });

  test("成功・next=//example.com なら /mentor へ", async () => {
    await expect(
      verifyTotp({ message: null }, form({ factorId: "first", code: "123456", next: "//example.com" })),
    ).rejects.toThrow("REDIRECT:/mentor");
    expect(redirect).toHaveBeenCalledWith("/mentor");
  });

  test("成功・next=/mentor/learners/<ID> ならそこへ", async () => {
    await expect(
      verifyTotp({ message: null }, form({ factorId: "first", code: "123456", next: "/mentor/learners/abc?x=1" })),
    ).rejects.toThrow("REDIRECT:/mentor/learners/abc");
  });

  test("確認ずみの認証アプリが無ければ登録の画面へ", async () => {
    requireMentorSignedIn.mockResolvedValue({
      userId: "user-1",
      profile: { role: "mentor" },
      user: { id: "user-1", factors: [{ id: "u", factor_type: "totp", status: "unverified" }] },
    });
    await expect(
      verifyTotp({ message: null }, form({ factorId: "u", code: "123456", next: "/mentor" })),
    ).rejects.toThrow("REDIRECT:/mentor/mfa/setup");
    expect(challenge).not.toHaveBeenCalled();
  });
});
