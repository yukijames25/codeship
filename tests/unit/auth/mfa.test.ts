import type { SupabaseClient, User } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MentorMfaPolicy } from "@/config/mfa";
import {
  mentorMfaGate,
  needsMfaForPasswordChange,
  readMentorMfaState,
  safeMfaNext,
  verifiedTotpFactors,
} from "@/lib/mfa";

const getUser = vi.fn();
const getClaims = vi.fn();
const single = vi.fn();
const from = vi.fn(() => ({ select: () => ({ eq: () => ({ single }) }) }));
const supabase = { auth: { getUser, getClaims }, from } as unknown as SupabaseClient;

const verifiedTotp = { id: "factor-1", factor_type: "totp", status: "verified" };
const unverifiedTotp = { id: "factor-2", factor_type: "totp", status: "unverified" };
const verifiedPhone = { id: "factor-3", factor_type: "phone", status: "verified" };

function userWith(factors: { id: string; factor_type: string; status: string }[]): User {
  return { id: "user-1", email: "mentor@example.test", factors } as unknown as User;
}

beforeEach(() => {
  getUser.mockReset();
  getClaims.mockReset();
  single.mockReset();
  from.mockClear();
});

describe("mentorMfaGate", () => {
  it.each<[MentorMfaPolicy, boolean, "aal1" | "aal2", string]>([
    ["off", false, "aal1", "ok"],
    ["off", true, "aal1", "ok"],
    ["off", true, "aal2", "ok"],
    ["optional", false, "aal1", "ok"],
    ["optional", true, "aal1", "verify"],
    ["optional", true, "aal2", "ok"],
    ["required", false, "aal1", "enroll"],
    ["required", true, "aal1", "verify"],
    ["required", true, "aal2", "ok"],
  ])("方針 %s・認証アプリ %s・%s → %s", (policy, hasVerifiedFactor, currentLevel, expected) => {
    expect(mentorMfaGate(policy, { currentLevel, hasVerifiedFactor })).toBe(expected);
  });
});

describe("safeMfaNext", () => {
  it.each<[string | null | undefined, string]>([
    ["/mentor", "/mentor"],
    ["/mentor/learners/abc", "/mentor/learners/abc"],
    ["/auth/set-password", "/auth/set-password"],
    ["", "/mentor"],
    [null, "/mentor"],
    [undefined, "/mentor"],
    ["/", "/mentor"],
    ["/mentorx", "/mentor"],
    ["/auth/set-password/x", "/mentor"],
    ["/auth/callback", "/mentor"],
    ["//example.com", "/mentor"],
    ["//example.com/mentor", "/mentor"],
    ["https://example.com/mentor", "/mentor"],
    ["mentor", "/mentor"],
    ["/mentor\\..", "/mentor"],
    ["/\\example.com", "/mentor"],
    ["/auth/set-password?x=1", "/auth/set-password"],
    ["/mentor/learners/abc#a", "/mentor/learners/abc"],
    ["/mentorx?next=/mentor", "/mentor"],
    ["?/mentor", "/mentor"],
  ])("%j → %s", (next, expected) => {
    expect(safeMfaNext(next)).toBe(expected);
  });
});

describe("verifiedTotpFactors", () => {
  it("確認ずみの TOTP だけを数える（unverified と phone は数えない）", () => {
    expect(verifiedTotpFactors(userWith([verifiedTotp, unverifiedTotp, verifiedPhone]))).toEqual(["factor-1"]);
  });

  it("user が null・factors が無いときは空", () => {
    expect(verifiedTotpFactors(null)).toEqual([]);
    expect(verifiedTotpFactors({})).toEqual([]);
  });
});

describe("readMentorMfaState", () => {
  it("claims.aal が aal2 なら aal2", async () => {
    getClaims.mockResolvedValue({ data: { claims: { aal: "aal2" } }, error: null });
    expect(await readMentorMfaState(supabase, userWith([verifiedTotp, unverifiedTotp]))).toEqual({
      currentLevel: "aal2",
      hasVerifiedFactor: true,
      verifiedFactorIds: ["factor-1"],
    });
  });

  it("claims.aal が aal1 なら aal1", async () => {
    getClaims.mockResolvedValue({ data: { claims: { aal: "aal1" } }, error: null });
    expect(await readMentorMfaState(supabase, userWith([]))).toEqual({
      currentLevel: "aal1",
      hasVerifiedFactor: false,
      verifiedFactorIds: [],
    });
  });

  it("getClaims がエラーなら aal1", async () => {
    getClaims.mockResolvedValue({ data: null, error: { message: "invalid JWT" } });
    const state = await readMentorMfaState(supabase, userWith([verifiedTotp]));
    expect(state.currentLevel).toBe("aal1");
  });

  it("getClaims が例外を投げても aal1", async () => {
    getClaims.mockRejectedValue(new Error("network"));
    const state = await readMentorMfaState(supabase, userWith([verifiedTotp]));
    expect(state.currentLevel).toBe("aal1");
  });

  it("aal が知らない値なら aal1", async () => {
    getClaims.mockResolvedValue({ data: { claims: { aal: "aal3" } }, error: null });
    const state = await readMentorMfaState(supabase, userWith([verifiedTotp]));
    expect(state.currentLevel).toBe("aal1");
  });
});

describe("needsMfaForPasswordChange", () => {
  function setUp(opts: {
    factors?: { id: string; factor_type: string; status: string }[];
    role?: "mentor" | "learner";
    aal?: "aal1" | "aal2";
  }) {
    getUser.mockResolvedValue({ data: { user: userWith(opts.factors ?? []) }, error: null });
    single.mockResolvedValue({ data: { role: opts.role ?? "mentor" }, error: null });
    getClaims.mockResolvedValue({ data: { claims: { aal: opts.aal ?? "aal1" } }, error: null });
  }

  it("メンター・確認ずみの認証アプリあり・aal1 → verify", async () => {
    setUp({ factors: [verifiedTotp], aal: "aal1" });
    expect(await needsMfaForPasswordChange(supabase)).toBe("verify");
  });

  it("メンター・aal2 → allow", async () => {
    setUp({ factors: [verifiedTotp], aal: "aal2" });
    expect(await needsMfaForPasswordChange(supabase)).toBe("allow");
  });

  it("メンター・認証アプリなし → allow", async () => {
    setUp({ factors: [], aal: "aal1" });
    expect(await needsMfaForPasswordChange(supabase)).toBe("allow");
  });

  it("メンター・unverified だけ → allow", async () => {
    setUp({ factors: [unverifiedTotp], aal: "aal1" });
    expect(await needsMfaForPasswordChange(supabase)).toBe("allow");
  });

  it("学習者 → allow", async () => {
    setUp({ factors: [verifiedTotp], role: "learner", aal: "aal1" });
    expect(await needsMfaForPasswordChange(supabase)).toBe("allow");
  });

  it("getUser がエラー → error", async () => {
    setUp({ factors: [verifiedTotp] });
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "Auth session missing" } });
    expect(await needsMfaForPasswordChange(supabase)).toBe("error");
  });

  it("profiles がエラー → error", async () => {
    setUp({ factors: [verifiedTotp] });
    single.mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    expect(await needsMfaForPasswordChange(supabase)).toBe("error");
  });

  it("getClaims がエラー → error", async () => {
    setUp({ factors: [verifiedTotp] });
    getClaims.mockResolvedValue({ data: null, error: { message: "invalid JWT" } });
    expect(await needsMfaForPasswordChange(supabase)).toBe("error");
  });

  it("どこかで例外が投げられても error", async () => {
    setUp({ factors: [verifiedTotp] });
    getClaims.mockRejectedValue(new Error("network"));
    expect(await needsMfaForPasswordChange(supabase)).toBe("error");
  });
});
