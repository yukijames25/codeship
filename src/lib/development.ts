import { PHASE_IDS, type PhaseId } from "@/lib/content/phase";
import { daysRemaining } from "@/lib/dates";
import type { ReviewResult } from "@/lib/review/result";

/** AI に送る本文の上限（字）。 */
export const REVIEW_BODY_MAX = 8000;
/** 保存できる本文の上限（字）。DB の check 制約と同じ。 */
export const SAVE_BODY_MAX = 50000;
/** 1人1日のレビュー回数の上限（日本時間の日で数え、unavailable も数える）。 */
export const DAILY_REVIEW_LIMIT = 20;
/** R3 で扱うアプリの番号（1本目だけ）。 */
export const APP_NO = 1;

export interface ArtifactRow {
  id: string;
  phase: PhaseId;
  body: string;
  created_at: string;
}

export interface ReviewRow {
  id: string;
  artifact_id: string;
  phase: PhaseId;
  status: "ok" | "unavailable";
  result: ReviewResult | null;
  model: string;
  created_at: string;
}

export interface PhaseStatus {
  phase: PhaseId;
  versions: number;
  latest: ArtifactRow | null;
  latestReview: ReviewRow | null;
  reviewed: boolean;
  unlocked: boolean;
}

function newestFirst<T extends { created_at: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

/**
 * 4つのフェーズの状態を PHASE_IDS の順に返す。
 * plan は常に開いていて、それ以外は前のフェーズにレビューの行（ok でも unavailable でも）があれば開く。
 */
export function phaseStatuses(artifacts: ArtifactRow[], reviews: ReviewRow[]): PhaseStatus[] {
  const statuses: PhaseStatus[] = [];
  PHASE_IDS.forEach((phase, i) => {
    const mine = newestFirst(artifacts.filter((a) => a.phase === phase));
    const myReviews = newestFirst(reviews.filter((r) => r.phase === phase));
    statuses.push({
      phase,
      versions: mine.length,
      latest: mine[0] ?? null,
      latestReview: myReviews[0] ?? null,
      reviewed: myReviews.length > 0,
      unlocked: i === 0 || statuses[i - 1].reviewed,
    });
  });
  return statuses;
}

/** 次に進むフェーズ（最初のレビューを受けていないフェーズ）。全部済んでいれば null。 */
export function nextPhase(statuses: PhaseStatus[]): PhaseId | null {
  return statuses.find((s) => !s.reviewed)?.phase ?? null;
}

/** 残り日数の表示。目標日が無ければ「未設定」。 */
export function remainingDaysLabel(targetEndDate: string | null, now: Date = new Date()): string {
  if (!targetEndDate) return "未設定";
  const days = daysRemaining(targetEndDate, now);
  return days >= 0 ? `残り ${days} 日` : `目標日を ${-days} 日過ぎています`;
}

/** ホームに出すフェーズの状態。 */
export function phaseStatusLabel(status: PhaseStatus): "未着手" | "保存済み" | "レビュー済み" {
  if (status.reviewed) return "レビュー済み";
  if (status.versions > 0) return "保存済み";
  return "未着手";
}

/** そのフェーズのレビューを受けたあとに進む先。最後（タスク分解）のあとは実装の画面。 */
export function nextStepAfter(phase: PhaseId): { kind: "phase"; phase: PhaseId } | { kind: "project"; href: string } {
  const next = PHASE_IDS[PHASE_IDS.indexOf(phase) + 1];
  return next ? { kind: "phase", phase: next } : { kind: "project", href: "/development/project" };
}
