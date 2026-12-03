import { describe, expect, test } from "vitest";
import { daysRemaining, todayInTokyo } from "@/lib/dates";

describe("todayInTokyo", () => {
  test("UTC 2026-12-10T16:00Z は日本時間で 2026-12-11", () => {
    expect(todayInTokyo(new Date("2026-12-10T16:00:00Z"))).toBe("2026-12-11");
  });
  test("UTC 2026-12-10T14:59Z はまだ日本時間で 2026-12-10", () => {
    expect(todayInTokyo(new Date("2026-12-10T14:59:00Z"))).toBe("2026-12-10");
  });
});

describe("daysRemaining", () => {
  test("終了日が日本時間の今日なら残り0日", () => {
    expect(daysRemaining("2026-12-11", new Date("2026-12-10T16:00:00Z"))).toBe(0);
  });
  test("日本時間の0:00〜9:00（UTCでは前日）でも日本の日付で数える", () => {
    expect(daysRemaining("2026-12-15", new Date("2026-12-10T16:00:00Z"))).toBe(4);
  });
  test("過ぎていたら負の数", () => {
    expect(daysRemaining("2026-12-09", new Date("2026-12-10T16:00:00Z"))).toBe(-2);
  });
  test("月をまたいでも数えられる", () => {
    expect(daysRemaining("2027-01-02", new Date("2026-12-30T00:00:00Z"))).toBe(3);
  });
});
