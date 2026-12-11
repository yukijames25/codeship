import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HINT_DAILY_LIMIT } from "@/config/limits";
import { tokyoDayStartIso } from "@/lib/dates";
import { HINT_HISTORY_MAX } from "./prompt";

/** 会話を読むときの、最新のメッセージの件数 */
export const HINT_CONVERSATION_LOAD_MAX = 40;
/** ai_messages.body の上限（DB の check と同じ） */
export const HINT_MESSAGE_BODY_MAX = 20_000;

export type HintMessageRow = {
  id: string;
  role: "user" | "assistant";
  body: string;
  rejected: boolean;
  created_at: string;
};

/**
 * 今日（日本時間）の学習者の質問（role = 'user'）の数。作り直し（弾いた応答）は assistant なので数えない。
 * 読めなければ例外。
 */
export async function countTodayQuestions(
  supabase: SupabaseClient,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const { count, error } = await supabase
    .from("ai_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("role", "user")
    .gte("created_at", tokyoDayStartIso(now));
  if (error) throw new Error(`ai_messages count: ${error.message}`);
  return count ?? 0;
}

/** 今日あと何回聞けるか（0 未満にはしない） */
export function remainingFrom(used: number): number {
  return Math.max(0, HINT_DAILY_LIMIT - used);
}

/**
 * 相談の種類。実装の相談（project）はプロジェクトに付いた会話、企画などの相談（phase）は project_id が null の会話。
 * 種類を分けて確かめ、実装の会話を企画の画面で続けない（その逆もしない）。
 */
export type HintScope = "project" | "phase";

/**
 * 自分の相談の会話か（scope の種類のものだけ）。メンターは RLS で他人の会話も読めるので、user_id で確かめる。
 * 読めなければ例外。
 */
export async function isOwnConversation(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
  scope: HintScope = "project",
): Promise<boolean> {
  const base = supabase
    .from("ai_conversations")
    .select("id")
    .eq("id", conversationId)
    .eq("user_id", userId)
    .eq("kind", "hint");
  const scoped = scope === "phase" ? base.is("project_id", null) : base.not("project_id", "is", null);
  const { data, error } = await scoped.maybeSingle<{ id: string }>();
  if (error) throw new Error(`ai_conversations: ${error.message}`);
  return data !== null;
}

/**
 * 会話のメッセージのうち弾いていないもの（rejected = false）を新しいほうから最新 40 件読み、古い順に並べて返す。
 * 学習者の RLS（R4b の migration）でも弾いた応答は読めないが、ここでも除いておく。読めなければ例外。
 */
export async function loadConversationMessages(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
): Promise<HintMessageRow[]> {
  const { data, error } = await supabase
    .from("ai_messages")
    .select("id, role, body, rejected, created_at")
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .eq("rejected", false)
    .order("created_at", { ascending: false })
    .limit(HINT_CONVERSATION_LOAD_MAX)
    .returns<HintMessageRow[]>();
  if (error) throw new Error(`ai_messages: ${error.message}`);
  return (data ?? []).slice().reverse();
}

/**
 * AI に渡す直前の会話（古い順、最大 6 件）。弾いた応答（rejected = true）は入れない
 * （入れると、弾いたコードをまた AI に見せてしまう）。
 */
export function hintHistory(messages: HintMessageRow[]): { role: "user" | "assistant"; body: string }[] {
  return messages
    .filter((m) => !(m.role === "assistant" && m.rejected))
    .map((m) => ({ role: m.role, body: m.body }))
    .slice(-HINT_HISTORY_MAX);
}

/** DB の上限に収まるよう、文字（コードポイント）で切る */
export function capBody(body: string): string {
  const cs = Array.from(body);
  return cs.length > HINT_MESSAGE_BODY_MAX ? cs.slice(0, HINT_MESSAGE_BODY_MAX).join("") : body;
}
