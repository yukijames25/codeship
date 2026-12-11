import { beforeEach, describe, expect, test, vi } from "vitest";

const enroll = vi.fn();
const unenroll = vi.fn();
const challengeAndVerify = vi.fn();
const getClaims = vi.fn();
const requireMentorSignedIn = vi.fn();
const revalidatePath = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getClaims, mfa: { enroll, unenroll, challengeAndVerify } } }),
}));
vi.mock("@/lib/auth", () => ({
  requireMentorSignedIn,
  MFA_PENDING_MESSAGE: "確認コードの入力がまだです。ページを読みなおしてください。",
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/cache", () => ({ revalidatePath }));

const { removeTotpFactor, startBackupEnroll, confirmBackupEnroll } = await import("@/app/mentor/mfa/actions");

const PENDING = "確認コードの入力がまだです。ページを読みなおしてください。";
const LAST = "最後の1つは消せません。先に新しい端末を登録してください。";

type Factor = { id: string; factor_type: string; status: string };
const v = (id: string): Factor => ({ id, factor_type: "totp", status: "verified" });

function mentorWith(factors: Factor[], aal: "aal1" | "aal2") {
  requireMentorSignedIn.mockResolvedValue({
    userId: "user-1",
    profile: { role: "mentor" },
    user: { id: "user-1", email: "mentor@example.test", factors },
  });
  getClaims.mockResolvedValue({ data: { claims: { aal } }, error: null });
}

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, val] of Object.entries(values)) fd.set(k, val);
  return fd;
}

beforeEach(() => {
  for (const f of [enroll, unenroll, challengeAndVerify, getClaims, requireMentorSignedIn, revalidatePath]) f.mockReset();
  redirect.mockClear();
  unenroll.mockResolvedValue({ data: {}, error: null });
  enroll.mockResolvedValue({
    data: {
      id: "backup-factor",
      type: "totp",
      friendly_name: "予備",
      totp: { qr_code: "<svg xmlns='http://www.w3.org/2000/svg'></svg>", secret: "ABCDEFGHIJKL", uri: "otpauth://x" },
    },
    error: null,
  });
  challengeAndVerify.mockResolvedValue({ data: { access_token: "t" }, error: null });
});

describe("aal1 のときは何もしない", () => {
  test("removeTotpFactor", async () => {
    mentorWith([v("f1"), v("f2")], "aal1");
    expect(await removeTotpFactor("f1")).toEqual({ ok: false, message: PENDING });
    expect(unenroll).not.toHaveBeenCalled();
  });

  test("startBackupEnroll", async () => {
    mentorWith([v("f1")], "aal1");
    expect(await startBackupEnroll()).toEqual({ ok: false, message: PENDING });
    expect(enroll).not.toHaveBeenCalled();
    expect(unenroll).not.toHaveBeenCalled();
  });

  test("confirmBackupEnroll", async () => {
    mentorWith([v("f1"), { id: "b1", factor_type: "totp", status: "unverified" }], "aal1");
    const res = await confirmBackupEnroll({ message: null }, form({ factorId: "b1", code: "123456" }));
    expect(res.message).toBe(PENDING);
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });

  test("claims が読めないときも aal1 と同じ", async () => {
    mentorWith([v("f1"), v("f2")], "aal2");
    getClaims.mockResolvedValue({ data: null, error: { message: "bad" } });
    expect(await removeTotpFactor("f1")).toEqual({ ok: false, message: PENDING });
    expect(unenroll).not.toHaveBeenCalled();
  });
});

describe("removeTotpFactor", () => {
  test("最後の1つは消せない（required）", async () => {
    mentorWith([v("f1"), { id: "u1", factor_type: "totp", status: "unverified" }], "aal2");
    expect(await removeTotpFactor("f1")).toEqual({ ok: false, message: LAST });
    expect(unenroll).not.toHaveBeenCalled();
  });

  test("2つあれば消せる", async () => {
    mentorWith([v("f1"), v("f2")], "aal2");
    expect(await removeTotpFactor("f2")).toEqual({ ok: true });
    expect(unenroll).toHaveBeenCalledWith({ factorId: "f2" });
    expect(revalidatePath).toHaveBeenCalledWith("/mentor/mfa");
  });

  test("ほかの人の ID は消さない", async () => {
    mentorWith([v("f1"), v("f2")], "aal2");
    const res = await removeTotpFactor("someone-else");
    expect(res.ok).toBe(false);
    expect(unenroll).not.toHaveBeenCalled();
  });

  test("unenroll がエラーならメッセージ", async () => {
    mentorWith([v("f1"), v("f2")], "aal2");
    unenroll.mockResolvedValue({ data: null, error: { message: "x" } });
    const res = await removeTotpFactor("f1");
    expect(res.ok).toBe(false);
  });
});

describe("予備の追加", () => {
  test("aal2 なら、未確認を消してから予備の名前で登録をはじめる", async () => {
    mentorWith([v("f1"), { id: "u1", factor_type: "totp", status: "unverified" }], "aal2");
    const res = await startBackupEnroll();
    expect(res.ok).toBe(true);
    expect(unenroll).toHaveBeenCalledWith({ factorId: "u1" });
    expect(unenroll).not.toHaveBeenCalledWith({ factorId: "f1" });
    const arg = enroll.mock.calls[0][0];
    expect(arg.factorType).toBe("totp");
    expect(arg.issuer).toBe("codeship");
    expect(arg.friendlyName).toMatch(/^予備-/);
    if (!res.ok) throw new Error("ok のはず");
    expect(res.secretGroups).toBe("ABCD EFGH IJKL");
  });

  test("6けたでなければ送らない", async () => {
    mentorWith([v("f1"), { id: "b1", factor_type: "totp", status: "unverified" }], "aal2");
    const res = await confirmBackupEnroll({ message: null }, form({ factorId: "b1", code: "12" }));
    expect(res.message).toBe("6けたの数字を入れてください。");
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });

  test("自分の未確認でない ID は使わない", async () => {
    mentorWith([v("f1"), { id: "b1", factor_type: "totp", status: "unverified" }], "aal2");
    await confirmBackupEnroll({ message: null }, form({ factorId: "f1", code: "123456" }));
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });

  test("成功したら設定の画面へ", async () => {
    mentorWith([v("f1"), { id: "b1", factor_type: "totp", status: "unverified" }], "aal2");
    await expect(
      confirmBackupEnroll({ message: null }, form({ factorId: "b1", code: "123456" })),
    ).rejects.toThrow("REDIRECT:/mentor/mfa");
    expect(challengeAndVerify).toHaveBeenCalledWith({ factorId: "b1", code: "123456" });
  });

  test("まちがいはメッセージ", async () => {
    mentorWith([v("f1"), { id: "b1", factor_type: "totp", status: "unverified" }], "aal2");
    challengeAndVerify.mockResolvedValue({ data: null, error: { message: "Invalid" } });
    const res = await confirmBackupEnroll({ message: null }, form({ factorId: "b1", code: "123456" }));
    expect(res.message).toBe("数字がちがうか、時間がすぎました。アプリの新しい数字を入れてください。");
  });
});
