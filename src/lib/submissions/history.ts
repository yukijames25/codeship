import { scoreFromJudgments, type GradeResult, type Judgment } from "@/lib/grading/grade";

/** 提出履歴の1回分。判定は保存されたものをそのまま使う（課題ファイルが後で変わっても変えない） */
export interface SubmissionSummary {
  id: string;
  createdAt: string;
  score: number;
  maxScore: number;
  status: GradeResult["status"];
  judgments: Judgment[];
}

/** submissions から読む列 */
export interface SubmissionHistoryRow {
  id: string;
  created_at: string;
  score: number;
  max_score: number;
  status: string;
  judgments: unknown;
}

export const HISTORY_COLUMNS = "id, created_at, score, max_score, status, judgments";
export const HISTORY_LIMIT = 20;

const STATUSES = new Set(["violated", "ok", "pending"]);

/** jsonb の1要素を判定として読む。形が崩れていれば null（未知のフィールドは捨てる） */
export function toJudgment(v: unknown): Judgment | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (
    typeof o.criterionId !== "string" ||
    typeof o.condition !== "string" ||
    typeof o.explain !== "string" ||
    typeof o.deduct !== "number" ||
    typeof o.status !== "string" ||
    !STATUSES.has(o.status)
  ) {
    return null;
  }
  const j: Judgment = {
    criterionId: o.criterionId,
    condition: o.condition,
    explain: o.explain,
    deduct: o.deduct,
    status: o.status as Judgment["status"],
  };
  if (typeof o.label === "string") j.label = o.label;
  if (typeof o.note === "string") j.note = o.note;
  if (o.by === "mentor") j.by = "mentor";
  if (typeof o.mentorNote === "string") j.mentorNote = o.mentorNote;
  return j;
}

/** DB の行を画面用に変換する。judgments（jsonb）の形が崩れた要素は表示しない */
export function toSubmissionSummary(row: SubmissionHistoryRow): SubmissionSummary {
  const judgments = Array.isArray(row.judgments)
    ? row.judgments.map(toJudgment).filter((j): j is Judgment => j !== null)
    : [];
  return {
    id: row.id,
    createdAt: row.created_at,
    score: row.score,
    maxScore: row.max_score,
    status: row.status === "partial" ? "partial" : "graded",
    judgments,
  };
}

export const MENTOR_NOTE_MAX = 500;

/**
 * メンターの判定を、保存された judgments（jsonb）に書きこむ。純粋関数。
 * 該当する基準が無い・形が崩れているときは null。ほかの要素は触らない（deduct も保存されたものを使う）。
 */
export function applyMentorJudgment(
  judgments: unknown,
  maxScore: number,
  input: { criterionId: string; status: "ok" | "violated"; note: string },
): { judgments: unknown[]; score: number; status: GradeResult["status"] } | null {
  if (!Array.isArray(judgments)) return null;
  const index = judgments.findIndex((v) => toJudgment(v)?.criterionId === input.criterionId);
  if (index < 0) return null;
  const judged: Record<string, unknown> = { ...(judgments[index] as object), status: input.status, by: "mentor" };
  // 判定し直したとき、前のひとことを残さない
  if (input.note) judged.mentorNote = input.note;
  else delete judged.mentorNote;
  const next = judgments.map((v, i) => (i === index ? judged : v));
  const valid = next.map(toJudgment).filter((j): j is Judgment => j !== null);
  return { judgments: next, ...scoreFromJudgments(valid, maxScore) };
}
