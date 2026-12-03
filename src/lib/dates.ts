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

const tokyoTimeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** 日本時間の時刻（HH:MM）。 */
export function timeInTokyo(iso: string | Date): string {
  return tokyoTimeFormat.format(typeof iso === "string" ? new Date(iso) : iso);
}
