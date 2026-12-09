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
  /** メンターが判定を書きかえたときだけ入る */
  by?: "mentor";
  /** メンターのひとこと（空なら入らない） */
  mentorNote?: string;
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
  return { judgments, maxScore: assignment.points, ...scoreFromJudgments(judgments, assignment.points) };
}

/** 判定から点数と状態を決める。保留が1つでも残れば partial（暫定） */
export function scoreFromJudgments(
  judgments: Pick<Judgment, "status" | "deduct">[],
  points: number,
): Pick<GradeResult, "score" | "status"> {
  const deducted = judgments.reduce((s, j) => s + (j.status === "violated" ? j.deduct : 0), 0);
  return {
    score: Math.max(0, points - deducted),
    status: judgments.some((j) => j.status === "pending") ? "partial" : "graded",
  };
}
