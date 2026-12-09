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

/** 日本時間の今日 0:00 を UTC の ISO 文字列で返す（例: 日本時間 12/10 0:00 → "2026-12-09T15:00:00.000Z"）。 */
export function tokyoDayStartIso(now: Date = new Date()): string {
  return new Date(`${todayInTokyo(now)}T00:00:00+09:00`).toISOString();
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

/**
 * 日本時間のその日（YYYY-MM-DD）の範囲。start 以上 end 未満で絞る。
 * 日本時間には夏時間が無いので、オフセットは常に +09:00。
 */
export function tokyoDayRange(ymd: string): { start: string; end: string } {
  const [y, m, d] = ymd.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return { start: `${ymd}T00:00:00+09:00`, end: `${next}T00:00:00+09:00` };
}

/** 日本時間の日時（YYYY/MM/DD HH:MM）。 */
export function dateTimeInTokyo(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return `${todayInTokyo(d).replaceAll("-", "/")} ${timeInTokyo(d)}`;
}
