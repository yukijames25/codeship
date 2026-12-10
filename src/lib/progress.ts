import type { Assignment } from "@/lib/content/schema";

export interface SubmissionSummaryRow {
  assignment_id: string;
  score: number;
  max_score: number;
  status: "graded" | "partial";
  created_at: string;
}

export interface AssignmentProgress {
  assignmentId: string;
  bestScore: number | null;
  maxScore: number;
  latestStatus: "graded" | "partial" | null;
  attempts: number;
}

/** day → order の順に並べた課題（元の配列は変えない）。 */
export function sortAssignments(assignments: Assignment[]): Assignment[] {
  return [...assignments].sort((x, y) => x.day - y.day || x.order - y.order);
}

export function summarizeProgress(
  assignments: Assignment[],
  rows: SubmissionSummaryRow[],
): {
  byId: Record<string, AssignmentProgress>;
  submittedCount: number;
  nextAssignmentId: string | null;
} {
  const sorted = sortAssignments(assignments);
  const byId: Record<string, AssignmentProgress> = {};
  const latestAt: Record<string, string> = {};

  for (const a of sorted) {
    byId[a.id] = {
      assignmentId: a.id,
      bestScore: null,
      maxScore: a.points,
      latestStatus: null,
      attempts: 0,
    };
  }

  for (const r of rows) {
    const p = byId[r.assignment_id];
    if (!p) continue;
    p.attempts += 1;
    if (p.bestScore === null || r.score > p.bestScore) p.bestScore = r.score;
    if (latestAt[r.assignment_id] === undefined || Date.parse(r.created_at) > Date.parse(latestAt[r.assignment_id])) {
      latestAt[r.assignment_id] = r.created_at;
      p.latestStatus = r.status;
    }
  }

  const submittedCount = sorted.filter((a) => byId[a.id].attempts > 0).length;
  const next = sorted.find((a) => byId[a.id].attempts === 0);
  return { byId, submittedCount, nextAssignmentId: next ? next.id : null };
}

/** 1回以上提出した課題の id。 */
export function submittedIdsOf(byId: Record<string, AssignmentProgress>): Set<string> {
  return new Set(Object.values(byId).filter((p) => p.attempts > 0).map((p) => p.assignmentId));
}
