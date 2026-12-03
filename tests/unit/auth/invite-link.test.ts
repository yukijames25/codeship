import { describe, expect, test } from "vitest";
import { addDays, buildAcceptUrl, inviteInputSchema, isUserCreatedSince, parseAcceptType } from "@/lib/invite";

describe("buildAcceptUrl", () => {
  test("/auth/accept に token_hash と type=invite を付ける", () => {
    expect(buildAcceptUrl("https://codeship.example.com", "abc123")).toBe(
      "https://codeship.example.com/auth/accept?token_hash=abc123&type=invite",
    );
  });

  test("token_hash を URL エンコードする", () => {
    const url = buildAcceptUrl("https://codeship.example.com", "a+b/c=d&e f");
    expect(url).toBe(
      "https://codeship.example.com/auth/accept?token_hash=a%2Bb%2Fc%3Dd%26e%20f&type=invite",
    );
    expect(new URL(url).searchParams.get("token_hash")).toBe("a+b/c=d&e f");
  });

  test("パスワード再設定リンクは type=recovery", () => {
    expect(buildAcceptUrl("https://codeship.example.com", "t", "recovery")).toBe(
      "https://codeship.example.com/auth/accept?token_hash=t&type=recovery",
    );
  });

  test("siteUrl の末尾に / があっても // にならない", () => {
    expect(buildAcceptUrl("https://codeship.example.com/", "t")).toBe(
      "https://codeship.example.com/auth/accept?token_hash=t&type=invite",
    );
    expect(buildAcceptUrl("https://codeship.example.com//", "t")).toBe(
      "https://codeship.example.com/auth/accept?token_hash=t&type=invite",
    );
  });
});

describe("inviteInputSchema", () => {
  const valid = {
    email: "learner@example.com",
    displayName: "山田 花子",
    purpose: "job_hunting" as const,
    startDate: "2026-12-10",
  };

  test("正しい入力は通る", () => {
    expect(inviteInputSchema.safeParse(valid).success).toBe(true);
  });

  test("開始日は null でもよい", () => {
    expect(inviteInputSchema.safeParse({ ...valid, startDate: null }).success).toBe(true);
  });

  test("purpose は other も通る", () => {
    expect(inviteInputSchema.safeParse({ ...valid, purpose: "other" }).success).toBe(true);
  });

  test("メール形式でなければ失敗", () => {
    expect(inviteInputSchema.safeParse({ ...valid, email: "not-an-email" }).success).toBe(false);
    expect(inviteInputSchema.safeParse({ ...valid, email: "" }).success).toBe(false);
  });

  test("表示名が空なら失敗（空白だけも失敗）", () => {
    expect(inviteInputSchema.safeParse({ ...valid, displayName: "" }).success).toBe(false);
    expect(inviteInputSchema.safeParse({ ...valid, displayName: "   " }).success).toBe(false);
  });

  test("purpose が想定外なら失敗", () => {
    expect(inviteInputSchema.safeParse({ ...valid, purpose: "fun" }).success).toBe(false);
  });

  test("開始日は YYYY-MM-DD か null だけ", () => {
    for (const bad of ["2026/12/10", "2026-1-5", "20261210", "", "2026-12-10T00:00:00Z", "2026-02-30", "2026-13-01"]) {
      expect(inviteInputSchema.safeParse({ ...valid, startDate: bad }).success, bad).toBe(false);
    }
    expect(inviteInputSchema.safeParse({ ...valid, startDate: undefined }).success).toBe(false);
  });
});

describe("addDays", () => {
  test("同じ月の中で足す", () => {
    expect(addDays("2026-12-03", 10)).toBe("2026-12-13");
  });

  test("月をまたぐ", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  test("うるう年の2月", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-29", 1)).toBe("2028-03-01");
  });

  test("年をまたぐ", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-12-03", 60)).toBe("2027-02-01");
  });

  test("0日なら同じ日付", () => {
    expect(addDays("2026-12-03", 0)).toBe("2026-12-03");
  });

  test("不正な日付は例外", () => {
    expect(() => addDays("2026/12/03", 1)).toThrow();
    expect(() => addDays("2026-02-30", 1)).toThrow();
  });
});

describe("isUserCreatedSince", () => {
  const start = Date.parse("2026-12-03T10:00:00.000Z");

  test("呼び出し開始後に作られたユーザーは true", () => {
    expect(isUserCreatedSince("2026-12-03T10:00:01.000Z", start)).toBe(true);
  });

  test("数秒の時計のずれは許す", () => {
    expect(isUserCreatedSince("2026-12-03T09:59:57.000Z", start)).toBe(true);
  });

  test("以前から居るユーザーは false", () => {
    expect(isUserCreatedSince("2026-12-03T09:50:00.000Z", start)).toBe(false);
    expect(isUserCreatedSince("2026-11-30T10:00:00.000Z", start)).toBe(false);
  });

  test("created_at が無い・読めないなら false（消さない側に倒す）", () => {
    expect(isUserCreatedSince(undefined, start)).toBe(false);
    expect(isUserCreatedSince("garbage", start)).toBe(false);
  });
});

describe("parseAcceptType", () => {
  test("recovery だけを recovery とし、それ以外はすべて invite", () => {
    expect(parseAcceptType("recovery")).toBe("recovery");
    expect(parseAcceptType("invite")).toBe("invite");
    for (const other of [undefined, null, "", "signup", "magiclink", "email_change", "RECOVERY", ["recovery"]]) {
      expect(parseAcceptType(other)).toBe("invite");
    }
  });
});
