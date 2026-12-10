import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// サーバーでの失敗の理由を error_logs に残し、メンターが学習者の画面（最近のエラー）で調べられるようにする。
// error_logs は Yuki があとから手で作る（supabase/migrations/20261212010000_error_logs.sql）。
// 作る前でもアプリは今までどおり動く: 書けなければ何もせずに進み、読めなければ空にする。

export const ERROR_LOG_KINDS = [
  "hint",
  "review",
  "artifact_save",
  "project_save",
  "project_publish",
  "submission",
] as const;
export type ErrorLogKind = (typeof ERROR_LOG_KINDS)[number];

/** detail の上限（DB の check と同じ） */
export const ERROR_DETAIL_MAX = 500;
/** メンターの画面に出す件数 */
export const ERROR_LOG_LIMIT = 20;
/** 記録の書き込みを待つ上限。記録のために学習者への返事を遅らせすぎない */
const WRITE_TIMEOUT_MS = 3000;

export type ErrorLogRow = { id: string; kind: ErrorLogKind; detail: string; created_at: string };

/**
 * 失敗を記録に入れる文にする。DB のエラーはコードと文だけ（details の行の中身は入れない）、
 * 例外は名前と文、文字（AI の失敗の種類など）はそのまま。学習者のコードや質問は渡さないこと。
 */
export function errorDetail(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  if (e && typeof e === "object" && ("code" in e || "message" in e)) {
    const { code, message } = e as { code?: unknown; message?: unknown };
    return [code, message].filter((v) => typeof v === "string" && v !== "").join(" ");
  }
  return e === null ? "null" : typeof e;
}

/** AI が使えなかった理由（rate_limited は 1 分の枠か 1 日の枠かも）。 */
export function reasonDetail(reason: string, scope?: string): string {
  return scope ? `${reason} (${scope})` : reason;
}

/**
 * 失敗を 1 行記録する。どんな失敗でも例外を出さず、呼んだ側の返り値を変えない
 * （テーブルがまだ無い・鍵が無い・Supabase が止まっているときも、サーバーのログに出すだけ）。
 */
export async function logError(userId: string | null, kind: ErrorLogKind, detail: string): Promise<void> {
  try {
    const { error } = await createSupabaseAdminClient()
      .from("error_logs")
      .insert({ user_id: userId, kind, detail: Array.from(detail).slice(0, ERROR_DETAIL_MAX).join("") })
      .abortSignal(AbortSignal.timeout(WRITE_TIMEOUT_MS));
    if (error) console.error("error_logs insert failed", error.code);
  } catch (e) {
    console.error("error_logs insert failed", e instanceof Error ? e.name : typeof e);
  }
}

/** 学習者の最近のエラー（新しい順に 20 件）。テーブルが無い・読めないときは空。 */
export async function loadRecentErrors(supabase: SupabaseClient, userId: string): Promise<ErrorLogRow[]> {
  try {
    const { data, error } = await supabase
      .from("error_logs")
      .select("id, kind, detail, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(ERROR_LOG_LIMIT)
      .returns<ErrorLogRow[]>();
    if (error) {
      console.error("load error_logs failed", error.code);
      return [];
    }
    return data ?? [];
  } catch (e) {
    console.error("load error_logs failed", e instanceof Error ? e.name : typeof e);
    return [];
  }
}
