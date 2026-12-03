const tokyoFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** 日本時間の今日の日付（YYYY-MM-DD）。 */
export function todayInTokyo(now: Date = new Date()): string {
  return tokyoFormat.format(now);
}

function toDayNumber(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** 終了日までの日数。日本時間で当日なら 0、過ぎていたら負。 */
export function daysRemaining(targetEndDate: string, now: Date = new Date()): number {
  return toDayNumber(targetEndDate) - toDayNumber(todayInTokyo(now));
}
