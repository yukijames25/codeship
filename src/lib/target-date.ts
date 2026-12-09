import { TARGET_DATE_REASON_MAX } from "@/config/limits";

export const TARGET_DATE_MESSAGES = {
  sessionExpired: "ログインが切れました。もう一度ログインしてください",
  dateRequired: "新しい終了日を選んでください",
  dateInvalid: "日付の形式が正しくありません",
  past: "今日より前の日付にはできません",
  notAfter: "今の終了日より後の日付を選んでください",
  reasonRequired: "延ばす理由を書いてください",
  reasonTooLong: `理由は${TARGET_DATE_REASON_MAX}字までです`,
  profileNotFound: "プロフィールが見つかりません。もう一度ログインしてください",
  failed: "終了日を延ばせませんでした。時間をおいてもう一度お試しください",
} as const;

/**
 * extend_target_date() の英語のエラーを、学習者に見せる日本語にする。
 * 知らないエラーは「延ばせませんでした」にまとめる（英語はそのまま出さない）。
 */
export function extendErrorMessage(error: { code?: string | null; message?: string | null }): string {
  const message = error.message ?? "";
  if (error.code === "42501" || message.includes("not authenticated")) return TARGET_DATE_MESSAGES.sessionExpired;
  // 理由の長さの check（DB は 500 字まで）
  if (error.code === "23514") return TARGET_DATE_MESSAGES.reasonTooLong;
  if (message.includes("new_date is required")) return TARGET_DATE_MESSAGES.dateRequired;
  if (message.includes("new_date must not be in the past")) return TARGET_DATE_MESSAGES.past;
  if (message.includes("new_date must be after the current target_end_date")) return TARGET_DATE_MESSAGES.notAfter;
  if (message.includes("profile not found")) return TARGET_DATE_MESSAGES.profileNotFound;
  // date 型にできない文字列（22007 / 22008）
  if (error.code === "22007" || error.code === "22008") return TARGET_DATE_MESSAGES.dateInvalid;
  return TARGET_DATE_MESSAGES.failed;
}

/** YYYY-MM-DD を 2026/12/31 の形にする。 */
export function slashDate(ymd: string): string {
  return ymd.replaceAll("-", "/");
}

/** 実在する YYYY-MM-DD か。 */
export function isValidYmd(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** 延ばせる最初の日: 日本時間の今日と、今の終了日の翌日の遅いほう。 */
export function extendMinDate(current: string | null, today: string): string {
  if (!current || !isValidYmd(current)) return today;
  const [y, m, d] = current.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return next > today ? next : today;
}
