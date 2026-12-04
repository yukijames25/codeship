import type { Assignment } from "@/lib/content/schema";
import { runCheck, type CheckInput, type CheckStatus } from "./checks";

export interface Judgment {
  criterionId: string;
  condition: string;
  /** 基準に label があるときだけ入る（古い提出の判定には無い） */
  label?: string;
  explain: string;
  deduct: number;
  status: CheckStatus;
  note?: string;
}
export interface GradeResult {
  judgments: Judgment[];
  score: number;
  maxScore: number;
  status: "graded" | "partial";
}

export function gradeSubmission(assignment: Assignment, input: CheckInput): GradeResult {
  const judgments: Judgment[] = assignment.criteria.map((c) => {
    const o = runCheck(c.check, input);
    const j: Judgment = {
      criterionId: c.id,
      condition: c.condition,
      explain: c.explain,
      deduct: c.deduct,
      status: o.status,
    };
    if (c.label !== undefined) j.label = c.label;
    if (o.note !== undefined) j.note = o.note;
    return j;
  });
  const deducted = judgments.reduce((s, j) => s + (j.status === "violated" ? j.deduct : 0), 0);
  return {
    judgments,
    score: Math.max(0, assignment.points - deducted),
    maxScore: assignment.points,
    status: judgments.some((j) => j.status === "pending") ? "partial" : "graded",
  };
}
