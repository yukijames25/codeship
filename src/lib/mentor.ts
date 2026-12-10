import type { Assignment } from "@/lib/content/schema";
import type { PhaseId } from "@/lib/content/phase";
import { HINT_DAILY_LIMIT } from "@/config/limits";
import { tokyoDayStartIso } from "@/lib/dates";
import { DAILY_REVIEW_LIMIT, nextPhase, phaseStatuses, type ArtifactRow, type ReviewRow } from "@/lib/development";
import { summarizeProgress, type SubmissionSummaryRow } from "@/lib/progress";

export interface LearnerSummary {
  submitted: number;
  total: number;
  lastSubmittedAt: string | null;
  pendingCount: number;
  stumbleCount: number;
  phase: "basics" | "development";
  /** 開発期の学習者が次に進むフェーズ。基礎期、または全フェーズ済みなら null。 */
  nextDevelopmentPhase: PhaseId | null;
  /** 開発期の学習者が振り返りのレビューを受けたか。基礎期なら false。 */
  retroReviewed: boolean;
}

export interface DevelopmentInput {
  phase: "basics" | "development";
  artifacts: ArtifactRow[];
  reviews: ReviewRow[];
}

/** メンターの一覧の「期」の欄。 */
export function developmentStageLabel(s: Pick<LearnerSummary, "nextDevelopmentPhase" | "retroReviewed">, title: (id: PhaseId) => string): string {
  if (s.nextDevelopmentPhase) return `開発期: 次は${title(s.nextDevelopmentPhase)}`;
  return s.retroReviewed ? "開発期: 振り返りまでレビュー済み" : "開発期: 計画のレビュー済み（実装中）";
}

/** 学習者1人分の集計。pendingCount は最新の提出が partial（考察の採点待ち）の課題の数。 */
export function summarizeLearner(
  assignments: Assignment[],
  rows: SubmissionSummaryRow[],
  stumbleCount: number,
  development: DevelopmentInput = { phase: "basics", artifacts: [], reviews: [] },
): LearnerSummary {
  const { byId, submittedCount } = summarizeProgress(assignments, rows);
  const pendingCount = Object.values(byId).filter((p) => p.latestStatus === "partial").length;
  let last: string | null = null;
  for (const r of rows) {
    if (!byId[r.assignment_id]) continue;
    if (last === null || Date.parse(r.created_at) > Date.parse(last)) last = r.created_at;
  }
  const statuses =
    development.phase === "development" ? phaseStatuses(development.artifacts, development.reviews) : [];
  return {
    submitted: submittedCount,
    total: assignments.length,
    lastSubmittedAt: last,
    pendingCount,
    stumbleCount,
    phase: development.phase,
    nextDevelopmentPhase: development.phase === "development" ? nextPhase(statuses) : null,
    retroReviewed: statuses.some((s) => s.phase === "retro" && s.reviewed),
  };
}

/** 学習者 1 人の、今日（日本時間）の AI の利用。 */
export interface AiUsageToday {
  /** ヒント相談の質問（ai_messages の role = 'user'）の数 */
  hints: number;
  /** レビューの数（AI が使えなかったものも入る。1 日の上限もこの数で数える） */
  reviews: number;
  /** そのうち AI が使えなかった（status = 'unavailable'）レビューの数 */
  unavailable: number;
}

/** 今日（日本時間）のヒントの質問とレビューを数える。hintTimes は質問の created_at。 */
export function todayAiUsage(
  hintTimes: string[],
  reviews: Pick<ReviewRow, "status" | "created_at">[],
  now: Date = new Date(),
): AiUsageToday {
  const dayStart = Date.parse(tokyoDayStartIso(now));
  const isToday = (iso: string) => Date.parse(iso) >= dayStart;
  const todayReviews = reviews.filter((r) => isToday(r.created_at));
  return {
    hints: hintTimes.filter(isToday).length,
    reviews: todayReviews.length,
    unavailable: todayReviews.filter((r) => r.status === "unavailable").length,
  };
}

/** メンターの一覧の「今日の AI」の欄。 */
export function aiUsageLabel(u: AiUsageToday): string {
  const base = `ヒント ${u.hints} / ${HINT_DAILY_LIMIT}・レビュー ${u.reviews} / ${DAILY_REVIEW_LIMIT}`;
  return u.unavailable > 0 ? `${base}（うち AI が使えなかった ${u.unavailable}）` : base;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** URL の id が uuid の形か（形がちがえば DB に問い合わせず 404 にする） */
export function isUuid(s: string): boolean {
  return UUID.test(s);
}

/** 認証ユーザー（auth.users）のうち、メンターの画面で使う列 */
export interface AuthUserFields {
  email?: string | null;
  email_confirmed_at?: string | null;
  last_sign_in_at?: string | null;
}

export interface LearnerAccount {
  email: string | null;
  /** 招待を受けたか（メールの確認かログインがあれば受けたとみなす） */
  accepted: boolean;
  lastSignInAt: string | null;
}

/** メンターの学習者ページに出す、登録のメールと招待の状態 */
export function learnerAccount(user: AuthUserFields): LearnerAccount {
  return {
    email: user.email || null,
    accepted: Boolean(user.email_confirmed_at || user.last_sign_in_at),
    lastSignInAt: user.last_sign_in_at || null,
  };
}

/** drafts の1行（コードの列は null になりうる） */
export interface DraftRow {
  assignment_id: string;
  html: string | null;
  css: string | null;
  js: string | null;
  updated_at: string;
}

/**
 * メンターに見せる書きかけ。最新の提出より新しく（または提出がまだ無く）、中身があるときだけ返す。
 * 提出と同じコードをくり返し出さないため。
 */
export function draftToShow(
  draft: DraftRow | undefined,
  latestSubmittedAt: string | undefined,
): { html: string; css: string; js: string; updated_at: string } | null {
  if (!draft) return null;
  const html = typeof draft.html === "string" ? draft.html : "";
  const css = typeof draft.css === "string" ? draft.css : "";
  const js = typeof draft.js === "string" ? draft.js : "";
  if (html.trim() === "" && css.trim() === "" && js.trim() === "") return null;
  if (latestSubmittedAt && !(Date.parse(draft.updated_at) > Date.parse(latestSubmittedAt))) return null;
  return { html, css, js, updated_at: draft.updated_at };
}
