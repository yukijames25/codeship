import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getUserIdOrNull } from "@/lib/auth";
import { HINT_DAILY_LIMIT, HINT_QUESTION_MAX } from "@/config/limits";
import { errorDetail, logError, reasonDetail } from "@/lib/error-log";
import { loadMyDevelopment } from "@/app/development/load-development";
import {
  PHASE_IDS,
  PRE_IMPLEMENTATION_PHASES,
  getPhase,
  isPhaseId,
  loadLearnedScope,
  type PhaseId,
} from "@/lib/content/phase";
import { remainingDaysLabel } from "@/lib/development";
import { requestHint, requestPhaseConsult, type HintOutcome } from "@/lib/hint/client";
import {
  capBody,
  countTodayQuestions,
  hintHistory,
  isOwnConversation,
  loadConversationMessages,
  remainingFrom,
  type HintMessageRow,
} from "@/lib/hint/log";
import {
  SESSION_EXPIRED,
  NOT_IN_DEVELOPMENT,
  NO_PROJECT,
  EMPTY_QUESTION,
  QUESTION_TOO_LONG,
  DAILY_LIMIT,
  CONVERSATION_NOT_FOUND,
  AI_UNAVAILABLE,
  AI_BUSY,
  AI_DAY_EXHAUSTED,
  CODE_ONLY,
  AI_TIMEOUT,
  SEND_FAILED,
  BAD_REQUEST,
  PHASE_LOCKED,
} from "@/lib/hint/messages";
import { formatLearnedScope } from "@/lib/hint/prompt";
import { loadOwnProject } from "@/lib/project/server";
import { reviewConfig } from "@/lib/review/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// ヒント相談の本体。/api/hint（Route Handler）から呼ぶ。
// Server Action にしないのは、Server Action は画面ごとに 1 つずつ順に送られ、最長 60 秒の相談が
// 書きかけの自動保存・版の保存・公開・ログアウトを待たせてしまうため（fetch なら並べて送れる）。

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** openPath として受け取るパスの最大文字数（それより長いものは「開いていない」として扱う） */
const OPEN_PATH_MAX = 200;

/**
 * phase を付けると、実装の前のフェーズ（企画・要件定義など）の相談になる。プロジェクトは要らず、
 * そのフェーズの保存した最新の文章を AI に見せる。会話は project_id = null で作る（新しい DB の列は使わない）。
 */
export type AskHintInput = {
  question: string;
  openPath: string | null;
  conversationId: string | null;
  phase?: string | null;
};
export type AskHintResult =
  | { ok: true; conversationId: string; answer: string; remaining: number }
  | { ok: false; message: string; remaining?: number; conversationId?: string };

/** 相談できるフェーズ（振り返りは実装のあとに書くので入れない） */
const CONSULT_PHASES: readonly PhaseId[] = PRE_IMPLEMENTATION_PHASES;

type Fail = { ok: false; message: string };
type Session = { supabase: SupabaseClient; userId: string; targetEndDate: string | null };
/** 何についての相談か */
type Target =
  | { kind: "project"; projectId: string; files: Record<string, string> }
  | { kind: "phase"; phase: PhaseId; draft: string | null };

/** ログインと開発期を確かめる。だめなら Fail。プロフィールが読めなければ例外。 */
async function developmentSession(): Promise<Session | Fail> {
  const userId = await getUserIdOrNull();
  if (!userId) return { ok: false, message: SESSION_EXPIRED };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("phase, target_end_date")
    .eq("id", userId)
    .single<{ phase: string; target_end_date?: string | null }>();
  if (error || !data) throw new Error(`profiles: ${error?.message ?? "not found"}`);
  if (data.phase !== "development") return { ok: false, message: NOT_IN_DEVELOPMENT };
  return { supabase, userId, targetEndDate: data.target_end_date ?? null };
}

function isFail(x: Session | Fail): x is Fail {
  return "ok" in x;
}

/** 相談の対象を決める。phase があればそのフェーズ（開いているか確かめる）、無ければ自分のプロジェクト */
async function loadTarget(supabase: SupabaseClient, userId: string, rawPhase: unknown): Promise<Target | Fail> {
  if (rawPhase === undefined || rawPhase === null) {
    const project = await loadOwnProject(supabase, userId);
    if (!project) return { ok: false, message: NO_PROJECT };
    return { kind: "project", projectId: project.id, files: project.files };
  }
  if (typeof rawPhase !== "string" || !(CONSULT_PHASES as readonly string[]).includes(rawPhase) || !isPhaseId(rawPhase)) {
    return { ok: false, message: BAD_REQUEST };
  }
  const { statuses } = await loadMyDevelopment(userId);
  const status = statuses[PHASE_IDS.indexOf(rawPhase)];
  if (!status?.unlocked) return { ok: false, message: PHASE_LOCKED };
  return { kind: "phase", phase: rawPhase, draft: status.latest?.body ?? null };
}

function failMessage(outcome: Extract<HintOutcome, { ok: false }>): string {
  if (outcome.reason === "code_only") return CODE_ONLY;
  if (outcome.reason === "timeout") return AI_TIMEOUT;
  if (outcome.reason === "rate_limited") return outcome.scope === "day" ? AI_DAY_EXHAUSTED : AI_BUSY;
  return AI_UNAVAILABLE;
}

/**
 * 学習者の質問に AI のヒントで答える。
 * 順番: ログイン → 開発期 → プロジェクト（phase があれば、そのフェーズが開いているか）→ 質問の長さ → 回数 → 管理用クライアント → 会話（無ければ作る）
 * → 質問を保存 → AI → 応答を保存（弾いた応答も rejected = true）→ 返す。
 * AI が使えなくても、保存した質問は回数に数える。ai_* は学習者には書けないので、書くのは管理用クライアントだけ。
 */
export async function askHint(input: unknown): Promise<AskHintResult> {
  // 例外で終わったときに、誰の失敗かを記録するために持つ
  let who: string | null = null;
  try {
    const session = await developmentSession();
    if (isFail(session)) return session;
    const { supabase, userId, targetEndDate } = session;
    who = userId;

    const raw = (input && typeof input === "object" ? input : {}) as Partial<AskHintInput>;
    const target = await loadTarget(supabase, userId, raw.phase);
    if ("ok" in target) return target;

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
      await logError(userId, "hint", errorDetail(e));
      return { ok: false, message: SEND_FAILED };
    }

    // 会話: 渡されたものは自分の会話かを確かめ、無ければ作る
    let convId: string;
    let previous: HintMessageRow[] = [];
    if (conversationId !== null) {
      if (!(await isOwnConversation(supabase, userId, conversationId, target.kind))) {
        return { ok: false, message: CONVERSATION_NOT_FOUND };
      }
      convId = conversationId;
      previous = await loadConversationMessages(supabase, userId, convId);
    } else {
      const { data, error } = await admin
        .from("ai_conversations")
        .insert({ user_id: userId, project_id: target.kind === "project" ? target.projectId : null, kind: "hint" })
        .select("id")
        .single<{ id: string }>();
      if (error || !data) {
        console.error("askHint conversation insert failed", error?.code, error?.message);
        await logError(userId, "hint", errorDetail(error ?? "ai_conversations insert: no row"));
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
        await logError(userId, "hint", errorDetail(error));
        return { ok: false, message: SEND_FAILED, conversationId: convId };
      }
    }
    const remaining = remainingFrom(used + 1);

    // 質問はもう保存して数えたので、ここから先で例外が出ても会話と残りの回数を返す。
    // requestHint は作り直しも含めて全体で約 45 秒で打ち切る（/api/hint の maxDuration は 60 秒）
    let outcome: HintOutcome;
    // requestHint の例外の中身（記録には reason の "error" よりこちらを残す）
    let thrown: string | null = null;
    try {
      const history = hintHistory(previous);
      const learnedScope = formatLearnedScope(loadLearnedScope());
      if (target.kind === "project") {
        outcome = await requestHint({ question, files: target.files, openPath, history, learnedScope });
      } else {
        const phase = getPhase(target.phase);
        outcome = await requestPhaseConsult({
          question,
          phase: { title: phase.title, purpose: phase.purpose, criteria: phase.criteria.map((c) => c.title) },
          draft: target.draft,
          history,
          learnedScope,
          remainingDays: remainingDaysLabel(targetEndDate),
        });
      }
    } catch (e) {
      console.error("askHint requestHint threw", e);
      thrown = errorDetail(e);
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
      if (outcome.reason !== "code_only") {
        console.error("askHint AI unavailable", outcome.reason);
        await logError(
          userId,
          "hint",
          thrown ?? reasonDetail(outcome.reason, outcome.reason === "rate_limited" ? outcome.scope : undefined),
        );
      }
      return { ok: false, message: failMessage(outcome), remaining, conversationId: convId };
    }
    return { ok: true, conversationId: convId, answer: outcome.text, remaining };
  } catch (e) {
    console.error("askHint failed", e);
    await logError(who, "hint", errorDetail(e));
    return { ok: false, message: SEND_FAILED };
  }
}
