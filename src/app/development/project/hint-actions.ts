"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { getUserIdOrNull } from "@/lib/auth";
import { HINT_DAILY_LIMIT, HINT_QUESTION_MAX } from "@/config/limits";
import { loadLearnedScope } from "@/lib/content/phase";
import { requestHint, type HintOutcome } from "@/lib/hint/client";
import {
  capBody,
  countTodayQuestions,
  hintHistory,
  isOwnConversation,
  loadConversationMessages,
  remainingFrom,
  type HintMessageRow,
} from "@/lib/hint/log";
import { formatLearnedScope } from "@/lib/hint/prompt";
import { loadOwnProject } from "@/lib/project/server";
import { reviewConfig } from "@/lib/review/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
const NOT_IN_DEVELOPMENT = "先に開発期へ進んでください";
const NO_PROJECT = "先にプロジェクトを作ってください";
const EMPTY_QUESTION = "質問を書いてください";
const QUESTION_TOO_LONG = `質問は${HINT_QUESTION_MAX}文字までです`;
const DAILY_LIMIT = `今日の相談は${HINT_DAILY_LIMIT}回までです。明日またどうぞ`;
const CONVERSATION_NOT_FOUND = "その相談が見つかりません";
const AI_UNAVAILABLE = "いまは AI に相談できません。少し待ってからもう一度どうぞ";
const CODE_ONLY = "ヒントにできませんでした。聞き方を変えてみてください";
const AI_TIMEOUT = "AI の返事に時間がかかりすぎました。少し待ってからもう一度どうぞ";
const SEND_FAILED = "相談を送れませんでした。時間をおいてもう一度お試しください";
const LOAD_FAILED = "相談を読み込めませんでした。時間をおいてもう一度お試しください";

/** openPath として受け取るパスの最大文字数（それより長いものは「開いていない」として扱う） */
const OPEN_PATH_MAX = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AskHintInput = { question: string; openPath: string | null; conversationId: string | null };
export type AskHintResult =
  | { ok: true; conversationId: string; answer: string; remaining: number }
  | { ok: false; message: string; remaining?: number; conversationId?: string };

export type HintChatMessage = { id: string; role: "user" | "assistant"; body: string; createdAt: string };
export type LoadHintConversationResult = { ok: true; messages: HintChatMessage[] } | { ok: false; message: string };

type Fail = { ok: false; message: string };
type Session = { supabase: SupabaseClient; userId: string };

/** ログインと開発期を確かめる。だめなら Fail。プロフィールが読めなければ例外。 */
async function developmentSession(): Promise<Session | Fail> {
  const userId = await getUserIdOrNull();
  if (!userId) return { ok: false, message: SESSION_EXPIRED };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("phase")
    .eq("id", userId)
    .single<{ phase: string }>();
  if (error || !data) throw new Error(`profiles: ${error?.message ?? "not found"}`);
  if (data.phase !== "development") return { ok: false, message: NOT_IN_DEVELOPMENT };
  return { supabase, userId };
}

function isFail(x: Session | Fail): x is Fail {
  return "ok" in x;
}

function failMessage(outcome: Extract<HintOutcome, { ok: false }>): string {
  if (outcome.reason === "code_only") return CODE_ONLY;
  if (outcome.reason === "timeout") return AI_TIMEOUT;
  return AI_UNAVAILABLE;
}

/**
 * 学習者の質問に AI のヒントで答える。
 * 順番: ログイン → 開発期 → プロジェクト → 質問の長さ → 回数 → 管理用クライアント → 会話（無ければ作る）
 * → 質問を保存 → AI → 応答を保存（弾いた応答も rejected = true）→ 返す。
 * AI が使えなくても、保存した質問は回数に数える。ai_* は学習者には書けないので、書くのは管理用クライアントだけ。
 */
export async function askHint(input: AskHintInput): Promise<AskHintResult> {
  try {
    const session = await developmentSession();
    if (isFail(session)) return session;
    const { supabase, userId } = session;

    const project = await loadOwnProject(supabase, userId);
    if (!project) return { ok: false, message: NO_PROJECT };

    const raw = input && typeof input === "object" ? input : ({} as Partial<AskHintInput>);
    if (typeof raw.question !== "string") return { ok: false, message: EMPTY_QUESTION };
    const question = raw.question.trim();
    if (question === "") return { ok: false, message: EMPTY_QUESTION };
    if (Array.from(question).length > HINT_QUESTION_MAX) return { ok: false, message: QUESTION_TOO_LONG };
    const openPath =
      typeof raw.openPath === "string" && raw.openPath.length <= OPEN_PATH_MAX ? raw.openPath : null;
    const conversationId = raw.conversationId ?? null;
    if (conversationId !== null && (typeof conversationId !== "string" || !UUID_RE.test(conversationId))) {
      return { ok: false, message: CONVERSATION_NOT_FOUND };
    }

    const used = await countTodayQuestions(supabase, userId);
    if (used >= HINT_DAILY_LIMIT) return { ok: false, message: DAILY_LIMIT, remaining: 0 };

    // 書き込む管理用クライアントを先に作る。作れない（設定の不備）なら何も書かず、AI も呼ばない
    let admin: SupabaseClient;
    try {
      admin = createSupabaseAdminClient();
    } catch (e) {
      console.error("askHint admin client failed", e);
      return { ok: false, message: SEND_FAILED };
    }

    // 会話: 渡されたものは自分の会話かを確かめ、無ければ作る
    let convId: string;
    let previous: HintMessageRow[] = [];
    if (conversationId !== null) {
      if (!(await isOwnConversation(supabase, userId, conversationId))) {
        return { ok: false, message: CONVERSATION_NOT_FOUND };
      }
      convId = conversationId;
      previous = await loadConversationMessages(supabase, userId, convId, { includeRejected: true });
    } else {
      const { data, error } = await admin
        .from("ai_conversations")
        .insert({ user_id: userId, project_id: project.id, kind: "hint" })
        .select("id")
        .single<{ id: string }>();
      if (error || !data) {
        console.error("askHint conversation insert failed", error?.code, error?.message);
        return { ok: false, message: SEND_FAILED };
      }
      convId = data.id;
    }

    // 質問を保存する（ここで 1 回と数える）。保存できなければ AI は呼ばない
    {
      const { error } = await admin
        .from("ai_messages")
        .insert({ conversation_id: convId, user_id: userId, role: "user", body: question });
      if (error) {
        console.error("askHint question insert failed", error.code, error.message);
        return { ok: false, message: SEND_FAILED, conversationId: convId };
      }
    }
    const remaining = remainingFrom(used + 1);

    // 質問はもう保存して数えたので、ここから先で例外が出ても会話と残りの回数を返す。
    // requestHint は作り直しも含めて全体で約 45 秒で打ち切る（ページの maxDuration は 60 秒）
    let outcome: HintOutcome;
    try {
      outcome = await requestHint({
        question,
        files: project.files,
        openPath,
        history: hintHistory(previous),
        learnedScope: formatLearnedScope(loadLearnedScope()),
      });
    } catch (e) {
      console.error("askHint requestHint threw", e);
      outcome = { ok: false, reason: "error", rejected: [] };
    }

    // 応答を古い順に 1 件ずつ保存する（同じ文で入れると created_at が同じになり、並びが決まらない）。
    // 保存できなくても、学習者には答えを返す（記録の失敗はログに残す）
    const model = outcome.ok ? outcome.model : reviewConfig(process.env).model;
    const rows = [
      ...outcome.rejected.map((body) => ({ body, rejected: true })),
      ...(outcome.ok ? [{ body: outcome.text, rejected: false }] : []),
    ];
    for (const row of rows) {
      try {
        const { error } = await admin.from("ai_messages").insert({
          conversation_id: convId,
          user_id: userId,
          role: "assistant",
          body: capBody(row.body),
          rejected: row.rejected,
          model,
        });
        if (error) console.error("askHint answer insert failed", error.code, error.message);
      } catch (e) {
        console.error("askHint answer insert failed", e);
      }
    }

    if (!outcome.ok) {
      if (outcome.reason !== "code_only") console.error("askHint AI unavailable", outcome.reason);
      return { ok: false, message: failMessage(outcome), remaining, conversationId: convId };
    }
    return { ok: true, conversationId: convId, answer: outcome.text, remaining };
  } catch (e) {
    console.error("askHint failed", e);
    return { ok: false, message: SEND_FAILED };
  }
}

/** 自分の相談の会話の最新 40 件（古い順）。弾いた応答は出さない。 */
export async function loadHintConversation(conversationId: string): Promise<LoadHintConversationResult> {
  try {
    const userId = await getUserIdOrNull();
    if (!userId) return { ok: false, message: SESSION_EXPIRED };
    if (typeof conversationId !== "string" || !UUID_RE.test(conversationId)) {
      return { ok: false, message: CONVERSATION_NOT_FOUND };
    }
    const supabase = await createSupabaseServerClient();
    if (!(await isOwnConversation(supabase, userId, conversationId))) {
      return { ok: false, message: CONVERSATION_NOT_FOUND };
    }
    const rows = await loadConversationMessages(supabase, userId, conversationId, { includeRejected: false });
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
