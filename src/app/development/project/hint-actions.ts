"use server";

import { getUserIdOrNull } from "@/lib/auth";
import { UUID_RE } from "@/lib/hint/ask";
import { countTodayQuestions, isOwnConversation, loadConversationMessages, remainingFrom } from "@/lib/hint/log";
import { CONVERSATION_NOT_FOUND, LOAD_FAILED, SESSION_EXPIRED } from "@/lib/hint/messages";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// 相談の読み出し（すぐ終わるので Server Action）。相談を送るのは /api/hint（lib/hint/ask.ts）

export type HintChatMessage = { id: string; role: "user" | "assistant"; body: string; createdAt: string };
export type LoadHintConversationResult = { ok: true; messages: HintChatMessage[] } | { ok: false; message: string };

/**
 * 自分の相談の会話の最新 40 件（古い順）。弾いた応答は出さない。
 * phase を付けると企画などの相談（project_id が null）の会話だけ、付けなければ実装の相談の会話だけを読む。
 */
export async function loadHintConversation(
  conversationId: string,
  phase: string | null = null,
): Promise<LoadHintConversationResult> {
  try {
    const userId = await getUserIdOrNull();
    if (!userId) return { ok: false, message: SESSION_EXPIRED };
    if (typeof conversationId !== "string" || !UUID_RE.test(conversationId)) {
      return { ok: false, message: CONVERSATION_NOT_FOUND };
    }
    const scope = typeof phase === "string" ? "phase" : "project";
    const supabase = await createSupabaseServerClient();
    if (!(await isOwnConversation(supabase, userId, conversationId, scope))) {
      return { ok: false, message: CONVERSATION_NOT_FOUND };
    }
    const rows = await loadConversationMessages(supabase, userId, conversationId);
    return {
      ok: true,
      messages: rows.map((m) => ({ id: m.id, role: m.role, body: m.body, createdAt: m.created_at })),
    };
  } catch (e) {
    console.error("loadHintConversation failed", e);
    return { ok: false, message: LOAD_FAILED };
  }
}

/**
 * 今日（日本時間）あと何回相談できるか。
 * 分からない（ログインしていない・読めない）ときは null。画面は null なら回数を出さない（0 と見せない）。
 * 本当の上限は askHint がサーバーで確かめる。
 */
export async function hintRemaining(): Promise<number | null> {
  try {
    const userId = await getUserIdOrNull();
    if (!userId) return null;
    const supabase = await createSupabaseServerClient();
    return remainingFrom(await countTodayQuestions(supabase, userId));
  } catch (e) {
    console.error("hintRemaining failed", e);
    return null;
  }
}
