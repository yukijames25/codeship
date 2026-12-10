import type { Assignment } from "@/lib/content/schema";
import type { PhaseId } from "@/lib/content/phase";
import { nextPhase, phaseStatuses, type ArtifactRow, type ReviewRow } from "@/lib/development";
import { daysRemaining, todayInTokyo } from "@/lib/dates";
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
 */
export function summarizeLearner(
  assignments: Assignment[],
  rows: SubmissionSummaryRow[],
  stumbleCount: number,
  development: DevelopmentInput = { phase: "basics", artifacts: [], reviews: [] },
): LearnerSummary {
  const { byId, submittedCount } = summarizeProgress(assignments, rows);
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
