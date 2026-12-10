import { beforeEach, describe, expect, test, vi } from "vitest";

const enroll = vi.fn();
const unenroll = vi.fn();
const challengeAndVerify = vi.fn();
const requireMentorSignedIn = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { mfa: { enroll, unenroll, challengeAndVerify } } }),
}));
vi.mock("@/lib/auth", () => ({ requireMentorSignedIn }));
vi.mock("next/navigation", () => ({ redirect }));

const { startTotpEnroll, confirmTotpEnroll } = await import("@/app/mentor/mfa/setup/actions");
const { MFA_MESSAGES } = await import("@/lib/mfa-messages");

function mentorWith(factors: { id: string; factor_type: string; status: string }[]) {
  requireMentorSignedIn.mockResolvedValue({
    userId: "user-1",
    profile: { role: "mentor" },
    user: { id: "user-1", email: "mentor@example.test", factors },
  });
}

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  enroll.mockReset();
  unenroll.mockReset();
  challengeAndVerify.mockReset();
  requireMentorSignedIn.mockReset();
  redirect.mockClear();
  unenroll.mockResolvedValue({ data: {}, error: null });
  enroll.mockResolvedValue({
    data: {
      id: "new-factor",
      type: "totp",
      friendly_name: "スマホ",
      totp: { qr_code: "<svg xmlns='http://www.w3.org/2000/svg'></svg>", secret: "ABCDEFGHIJKL", uri: "otpauth://x" },
    },
    error: null,
  });
});

describe("startTotpEnroll", () => {
  test("先に未確認の認証アプリを消してから、新しく登録をはじめる", async () => {
    mentorWith([
      { id: "old-unverified", factor_type: "totp", status: "unverified" },
      { id: "phone", factor_type: "phone", status: "unverified" },
    ]);
    const res = await startTotpEnroll();
    expect(res.ok).toBe(true);
    expect(unenroll).toHaveBeenCalledTimes(1);
    expect(unenroll).toHaveBeenCalledWith({ factorId: "old-unverified" });
    expect(unenroll.mock.invocationCallOrder[0]).toBeLessThan(enroll.mock.invocationCallOrder[0]);
  });

  test("enroll は認証アプリ（totp）で、issuer は codeship", async () => {
    mentorWith([]);
    await startTotpEnroll();
    expect(unenroll).not.toHaveBeenCalled();
    const arg = enroll.mock.calls[0][0];
    expect(arg.factorType).toBe("totp");
    expect(arg.issuer).toBe("codeship");
    expect(arg.friendlyName).toMatch(/^スマホ-/);
  });

  test("QR は data URL、文字は 4 文字ずつ区切る", async () => {
    mentorWith([]);
    const res = await startTotpEnroll();
    if (!res.ok) throw new Error("ok のはず");
    expect(res.factorId).toBe("new-factor");
    expect(res.qrDataUrl.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    expect(res.qrDataUrl).toContain(encodeURIComponent("<svg"));
    expect(res.secretGroups).toBe("ABCD EFGH IJKL");
  });

  test("秘密の文字と QR をログに出さない", async () => {
    mentorWith([]);
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    await startTotpEnroll();
    enroll.mockResolvedValueOnce({ data: null, error: { message: "fail" } });
    await startTotpEnroll();
    for (const s of spies) {
      for (const call of s.mock.calls) {
        expect(JSON.stringify(call)).not.toContain("ABCDEFGHIJKL");
        expect(JSON.stringify(call)).not.toContain("<svg");
      }
      s.mockRestore();
    }
  });

  test("enroll がエラーならメッセージを返す", async () => {
    mentorWith([]);
    enroll.mockResolvedValue({ data: null, error: { message: "fail" } });
    const res = await startTotpEnroll();
    expect(res).toEqual({ ok: false, message: MFA_MESSAGES.enrollFailed });
  });

  test("もう確認ずみの認証アプリがあれば、設定の画面へ", async () => {
    mentorWith([{ id: "f1", factor_type: "totp", status: "verified" }]);
    await expect(startTotpEnroll()).rejects.toThrow("REDIRECT:/mentor/mfa");
    expect(enroll).not.toHaveBeenCalled();
    expect(unenroll).not.toHaveBeenCalled();
  });
});

describe("confirmTotpEnroll", () => {
  test.each(["12345", "abcdef", "1234567", ""])("%j は 6 けたでないので送らない", async (code) => {
    mentorWith([{ id: "new-factor", factor_type: "totp", status: "unverified" }]);
    const res = await confirmTotpEnroll({ message: null }, form({ factorId: "new-factor", code }));
    expect(res.message).toBe("6けたの数字を入れてください。");
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });

  test("まちがい・時間切れはメッセージを返す", async () => {
    mentorWith([{ id: "new-factor", factor_type: "totp", status: "unverified" }]);
    challengeAndVerify.mockResolvedValue({ data: null, error: { message: "Invalid TOTP code entered" } });
    const res = await confirmTotpEnroll({ message: null }, form({ factorId: "new-factor", code: "123456" }));
    expect(res.message).toBe("数字がちがうか、時間がすぎました。アプリの新しい数字を入れてください。");
    expect(redirect).not.toHaveBeenCalled();
  });

  test("成功したら予備の案内つきで /mentor へ", async () => {
    mentorWith([{ id: "new-factor", factor_type: "totp", status: "unverified" }]);
    challengeAndVerify.mockResolvedValue({ data: { access_token: "t" }, error: null });
    await expect(
      confirmTotpEnroll({ message: null }, form({ factorId: "new-factor", code: " 123456 " })),
    ).rejects.toThrow("REDIRECT:/mentor?mfa=registered");
    expect(challengeAndVerify).toHaveBeenCalledWith({ factorId: "new-factor", code: "123456" });
  });

  test("自分の未確認の認証アプリでない factorId は使わない", async () => {
    mentorWith([{ id: "new-factor", factor_type: "totp", status: "unverified" }]);
    const res = await confirmTotpEnroll({ message: null }, form({ factorId: "someone-else", code: "123456" }));
    expect(res.message).toBe(MFA_MESSAGES.setupRestart);
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });
});
