import type { Assignment } from "@/lib/content/schema";
import type { PhaseId } from "@/lib/content/phase";
import type { Judgment } from "@/lib/grading/grade";
import { HINT_DAILY_LIMIT } from "@/config/limits";
import { DAILY_REVIEW_LIMIT, nextPhase, phaseStatuses, type ArtifactRow, type ReviewRow } from "@/lib/development";
import { daysRemaining, todayInTokyo, tokyoDayStartIso } from "@/lib/dates";
import { summarizeProgress, type SubmissionSummaryRow } from "@/lib/progress";

export interface LearnerSummary {
  submitted: number;
  total: number;
  lastSubmittedAt: string | null;
  /** 最後の活動の時刻。提出・成果物の保存・AI レビュー・プロジェクトの保存のうち、いちばん新しいもの。 */
  lastActivityAt: string | null;
  /** 開発期の成果物（企画など）をいちばん新しく保存した時刻。基礎期なら null。 */
  lastArtifactAt: string | null;
  pendingCount: number;
  /** 未解決のつまずきの数 */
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
  /** プロジェクトの updated_at（自動保存と版の保存で新しくなる）。プロジェクトが無ければ null。 */
  projectUpdatedAt?: string | null;
}

/** ISO の時刻のうち、いちばん新しいもの。1つも無ければ null。 */
function latest(times: Iterable<string | null | undefined>): string | null {
  let last: string | null = null;
  for (const t of times) {
    if (!t) continue;
    if (last === null || Date.parse(t) > Date.parse(last)) last = t;
  }
  return last;
}

/** その時刻から今日まで、日本時間の日付で何日たったか（今日なら 0）。 */
export function daysSinceInTokyo(iso: string, now: Date = new Date()): number {
  return 0 - daysRemaining(todayInTokyo(new Date(iso)), now);
}

/** メンターの一覧の「期」の欄。 */
export function developmentStageLabel(s: Pick<LearnerSummary, "nextDevelopmentPhase" | "retroReviewed">, title: (id: PhaseId) => string): string {
  if (s.nextDevelopmentPhase) return `開発期: 次は${title(s.nextDevelopmentPhase)}`;
  return s.retroReviewed ? "開発期: 振り返りまでレビュー済み" : "開発期: 計画のレビュー済み（実装中）";
}

/**
 * 学習者1人分の集計。pendingCount は最新の提出が partial（考察の採点待ち）の課題の数。
 * stumbleCount は呼び出し側で数えた、未解決のつまずきの数。
 * extras は発展課題（任意）。「提出済み n / N」には入れず、考察の保留と最後の活動には入れる（設計書 2026-12-11 D5・D9）。
 */
export function summarizeLearner(
  assignments: Assignment[],
  rows: SubmissionSummaryRow[],
  stumbleCount: number,
  development: DevelopmentInput = { phase: "basics", artifacts: [], reviews: [] },
  extras: Assignment[] = [],
): LearnerSummary {
  const { submittedCount } = summarizeProgress(assignments, rows);
  // 考察の保留と最後の提出は、必須と発展の両方から数える（メンターが判定しに行けるように）
  const { byId } = summarizeProgress([...assignments, ...extras], rows);
  const pendingCount = Object.values(byId).filter((p) => p.latestStatus === "partial").length;
  const last = latest(rows.filter((r) => byId[r.assignment_id]).map((r) => r.created_at));
  const lastArtifactAt =
    development.phase === "development" ? latest(development.artifacts.map((a) => a.created_at)) : null;
  const lastActivityAt = latest([
    last,
    ...development.artifacts.map((a) => a.created_at),
    ...development.reviews.map((r) => r.created_at),
    development.projectUpdatedAt,
  ]);
  const statuses =
    development.phase === "development" ? phaseStatuses(development.artifacts, development.reviews) : [];
  return {
    submitted: submittedCount,
    total: assignments.length,
    lastSubmittedAt: last,
    lastActivityAt,
    lastArtifactAt,
    pendingCount,
    stumbleCount,
    phase: development.phase,
    nextDevelopmentPhase: development.phase === "development" ? nextPhase(statuses) : null,
    retroReviewed: statuses.some((s) => s.phase === "retro" && s.reviewed),
  };
}

/**
 * 学習者ページの上に出す、課題ごとの最新の提出の考察の数（設計書 §11）。
 * aiViolatedCount は AI が ✗ にして、メンターがまだ確認・訂正していないもの（by: "ai"）。
 * aiUnknownCount はそのうち、保存庫に無い間違い（aiUnknown）。
 */
export function countAiReflection(latestJudgmentsByAssignment: Judgment[][]): {
  aiViolatedCount: number;
  aiUnknownCount: number;
} {
  let aiViolatedCount = 0;
  let aiUnknownCount = 0;
  for (const judgments of latestJudgmentsByAssignment) {
    for (const j of judgments) {
      if (j.by !== "ai" || j.status !== "violated") continue;
      aiViolatedCount++;
      if (j.aiUnknown) aiUnknownCount++;
    }
  }
  return { aiViolatedCount, aiUnknownCount };
}

/**
 * メンターの判定のフォームを出す判定か。保留と、AI・空の考察のルール・メンターが決めた判定（§11）。
 * メンターはいつでも書きかえられる。by の無い ✓／✗ はプログラムの判定なので出さない。
 */
export function showJudgeForm(j: Pick<Judgment, "status" | "by">): boolean {
  return j.status === "pending" || j.by !== undefined;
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
