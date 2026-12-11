import { beforeEach, describe, expect, test, vi } from "vitest";

const getUser = vi.fn();
const getClaims = vi.fn();
const single = vi.fn();
const from = vi.fn(() => ({ select: () => ({ eq: () => ({ single }) }) }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});
const notFound = vi.fn(() => {
  throw new Error("NOT_FOUND");
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser, getClaims }, from }),
}));
vi.mock("next/navigation", () => ({ redirect, notFound }));
vi.mock("@/config/mfa", () => ({ MENTOR_MFA_POLICY: "required" }));

const { requireMentor, requireMentorSignedIn, getMentorAccess, MFA_PENDING_MESSAGE } = await import("@/lib/auth");

const PROFILE_ROW = {
  id: "user-1",
  display_name: "メンター",
  role: "mentor",
  purpose: "other",
  start_date: null,
  target_end_date: null,
  phase: "basics",
};

const VERIFIED = [{ id: "factor-1", factor_type: "totp", status: "verified" }];

function signedIn(opts: { role?: "learner" | "mentor"; factors?: typeof VERIFIED; aal?: "aal1" | "aal2" }) {
  const role = opts.role ?? "mentor";
  getUser.mockResolvedValue({
    data: { user: { id: "user-1", email: "mentor@example.test", factors: opts.factors ?? [] } },
    error: null,
  });
  single.mockResolvedValue({ data: { ...PROFILE_ROW, role }, error: null });
  getClaims.mockResolvedValue({ data: { claims: { aal: opts.aal ?? "aal1" } }, error: null });
}

beforeEach(() => {
  getUser.mockReset();
  getClaims.mockReset();
  single.mockReset();
  redirect.mockClear();
  notFound.mockClear();
});

describe("requireMentor", () => {
  test("学習者は 404", async () => {
    signedIn({ role: "learner" });
    await expect(requireMentor()).rejects.toThrow("NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  test("未ログインは /login へ", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "Auth session missing" } });
    await expect(requireMentor()).rejects.toThrow("REDIRECT:/login");
  });

  test("認証アプリが無いメンターは登録の画面へ", async () => {
    signedIn({ factors: [] });
    await expect(requireMentor()).rejects.toThrow("REDIRECT:/mentor/mfa/setup");
    expect(redirect).toHaveBeenCalledWith("/mentor/mfa/setup");
  });

  test("未確認（unverified）の認証アプリだけなら、登録の画面へ", async () => {
    signedIn({ factors: [{ id: "f", factor_type: "totp", status: "unverified" }] });
    await expect(requireMentor()).rejects.toThrow("REDIRECT:/mentor/mfa/setup");
  });

  test("認証アプリあり・aal1 のメンターは確認の画面へ（next は既定 /mentor）", async () => {
    signedIn({ factors: VERIFIED, aal: "aal1" });
    await expect(requireMentor()).rejects.toThrow(/REDIRECT:/);
    const url = redirect.mock.calls[0][0];
    expect(url.startsWith("/mentor/mfa/verify?next=%2Fmentor")).toBe(true);
    expect(url).toBe("/mentor/mfa/verify?next=%2Fmentor");
  });

  test("自分のパスを渡せば next に入る（外のサイトは /mentor にする）", async () => {
    signedIn({ factors: VERIFIED, aal: "aal1" });
    await expect(requireMentor("/mentor/learners/abc")).rejects.toThrow(/REDIRECT:/);
    expect(redirect).toHaveBeenLastCalledWith("/mentor/mfa/verify?next=%2Fmentor%2Flearners%2Fabc");
    await expect(requireMentor("//example.com")).rejects.toThrow(/REDIRECT:/);
    expect(redirect).toHaveBeenLastCalledWith("/mentor/mfa/verify?next=%2Fmentor");
  });

  test("aal が読めなければ aal1 として確認の画面へ", async () => {
    signedIn({ factors: VERIFIED });
    getClaims.mockResolvedValue({ data: null, error: { message: "bad jwt" } });
    await expect(requireMentor()).rejects.toThrow(/REDIRECT:\/mentor\/mfa\/verify/);
  });

  test("aal2 ならプロフィールを返す", async () => {
    signedIn({ factors: VERIFIED, aal: "aal2" });
    const r = await requireMentor();
    expect(r.userId).toBe("user-1");
    expect(r.profile.role).toBe("mentor");
    expect(r.profile.displayName).toBe("メンター");
    expect(redirect).not.toHaveBeenCalled();
    expect(getUser).toHaveBeenCalledTimes(1);
  });
});

describe("requireMentorSignedIn（MFA の画面用。gate を見ない）", () => {
  test("aal1 でも通り、user も返す", async () => {
    signedIn({ factors: VERIFIED, aal: "aal1" });
    const r = await requireMentorSignedIn();
    expect(r.userId).toBe("user-1");
    expect(r.user.id).toBe("user-1");
    expect(redirect).not.toHaveBeenCalled();
    expect(getUser).toHaveBeenCalledTimes(1);
  });

  test("認証アプリが無くても通る", async () => {
    signedIn({ factors: [] });
    const r = await requireMentorSignedIn();
    expect(r.profile.role).toBe("mentor");
  });

  test("学習者は 404", async () => {
    signedIn({ role: "learner" });
    await expect(requireMentorSignedIn()).rejects.toThrow("NOT_FOUND");
  });
});

describe("getMentorAccess", () => {
  test("未ログイン → signed_out", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "Auth session missing" } });
    expect(await getMentorAccess()).toBe("signed_out");
  });

  test("プロフィールが読めない → signed_out", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "user-1", factors: [] } }, error: null });
    single.mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    expect(await getMentorAccess()).toBe("signed_out");
  });

  test("例外 → signed_out", async () => {
    getUser.mockRejectedValue(new Error("network"));
    expect(await getMentorAccess()).toBe("signed_out");
  });

  test("学習者 → not_mentor", async () => {
    signedIn({ role: "learner" });
    expect(await getMentorAccess()).toBe("not_mentor");
  });

  test("メンター・aal1 → mfa", async () => {
    signedIn({ factors: VERIFIED, aal: "aal1" });
    expect(await getMentorAccess()).toBe("mfa");
  });

  test("メンター・認証アプリなし → mfa", async () => {
    signedIn({ factors: [] });
    expect(await getMentorAccess()).toBe("mfa");
  });

  test("メンター・aal2 → ok", async () => {
    signedIn({ factors: VERIFIED, aal: "aal2" });
    expect(await getMentorAccess()).toBe("ok");
  });

  test("redirect も notFound も呼ばない", async () => {
    signedIn({ role: "learner" });
    await getMentorAccess();
    expect(redirect).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });
});

test("MFA_PENDING_MESSAGE は設計書の言葉", () => {
  expect(MFA_PENDING_MESSAGE).toBe("確認コードの入力がまだです。ページを読みなおしてください。");
});
