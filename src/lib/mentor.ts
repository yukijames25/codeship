import type { Assignment } from "@/lib/content/schema";
import type { PhaseId } from "@/lib/content/phase";
import type { Judgment } from "@/lib/grading/grade";
import { nextPhase, phaseStatuses, type ArtifactRow, type ReviewRow } from "@/lib/development";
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

/** メンターの判定のフォームを出す判定か。保留と、AI・空の考察のルールが決めた判定（§11） */
export function showJudgeForm(j: Pick<Judgment, "status" | "by">): boolean {
  return j.status === "pending" || j.by === "ai" || j.by === "rule";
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
