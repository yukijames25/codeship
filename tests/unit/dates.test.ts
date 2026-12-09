import { describe, expect, test } from "vitest";
import {
  dateTimeInTokyo,
  daysRemaining,
  timeInTokyo,
  todayInTokyo,
  tokyoDayRange,
  tokyoDayStartIso,
} from "@/lib/dates";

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

describe("timeInTokyo", () => {
  test("日本時間の HH:MM（24時間表記、ゼロ埋め）", () => {
    expect(timeInTokyo("2026-12-03T03:04:05.000Z")).toBe("12:04");
    expect(timeInTokyo("2026-12-02T15:00:00.000Z")).toBe("00:00");
    expect(timeInTokyo("2026-12-03T14:59:59.000Z")).toBe("23:59");
  });
});

describe("tokyoDayRange", () => {
  test("日本時間のその日の 0:00 から翌日の 0:00 まで", () => {
    expect(tokyoDayRange("2026-12-03")).toEqual({
      start: "2026-12-03T00:00:00+09:00",
      end: "2026-12-04T00:00:00+09:00",
    });
  });
  test("月末は翌月1日に繰り上がる", () => {
    expect(tokyoDayRange("2026-11-30").end).toBe("2026-12-01T00:00:00+09:00");
    expect(tokyoDayRange("2027-02-28").end).toBe("2027-03-01T00:00:00+09:00");
  });
  test("うるう年の 2月28日の翌日は 2月29日", () => {
    expect(tokyoDayRange("2028-02-28").end).toBe("2028-02-29T00:00:00+09:00");
  });
  test("年末は翌年1月1日に繰り上がる", () => {
    expect(tokyoDayRange("2026-12-31").end).toBe("2027-01-01T00:00:00+09:00");
  });
  test("範囲は UTC では前日 15:00 から（日本時間 0:00〜9:00 の提出も今日に入る）", () => {
    const { start, end } = tokyoDayRange("2026-12-04");
    expect(new Date(start).toISOString()).toBe("2026-12-03T15:00:00.000Z");
    expect(new Date(end).toISOString()).toBe("2026-12-04T15:00:00.000Z");
  });
});

describe("dateTimeInTokyo", () => {
  test("日本時間の YYYY/MM/DD HH:MM（UTC では前日でも日本の日付）", () => {
    expect(dateTimeInTokyo("2026-12-03T15:30:00.000Z")).toBe("2026/12/04 00:30");
  });
});

describe("tokyoDayStartIso", () => {
  test("日本時間の今日 0:00 を UTC の ISO 文字列で返す", () => {
    expect(tokyoDayStartIso(new Date("2026-12-09T16:00:00Z"))).toBe("2026-12-09T15:00:00.000Z");
  });
  test("日本時間の昼なら、その日の 0:00（UTC では前日 15:00）", () => {
    expect(tokyoDayStartIso(new Date("2026-12-09T03:00:00Z"))).toBe("2026-12-08T15:00:00.000Z");
  });
});
