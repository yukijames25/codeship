import type { Assignment } from "@/lib/content/schema";
import type { PhaseId } from "@/lib/content/phase";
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
}

export interface DevelopmentInput {
  phase: "basics" | "development";
  artifacts: ArtifactRow[];
  reviews: ReviewRow[];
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
  return {
    submitted: submittedCount,
    total: assignments.length,
    lastSubmittedAt: last,
    pendingCount,
    stumbleCount,
    phase: development.phase,
    nextDevelopmentPhase:
      development.phase === "development"
        ? nextPhase(phaseStatuses(development.artifacts, development.reviews))
        : null,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** URL の id が uuid の形か（形がちがえば DB に問い合わせず 404 にする） */
export function isUuid(s: string): boolean {
  return UUID.test(s);
}
