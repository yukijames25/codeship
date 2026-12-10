import { scoreFromJudgments, type AiTry, type GradeResult, type Judgment } from "@/lib/grading/grade";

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
const BY: ReadonlySet<string> = new Set(["mentor", "ai", "rule"]);
const AI_VERDICTS: ReadonlySet<string> = new Set(["ok", "violated"]);
const TRY_RESULTS: ReadonlySet<string> = new Set<AiTry["result"]>([
  "running",
  "ok",
  "no_key",
  "daily_cap",
  "rate_limited_minute",
  "rate_limited_day",
  "timeout",
  "error",
  "invalid",
  "guarded",
]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** jsonb の試行の記録 1 件を読む。形が崩れていれば null（未知のフィールドは捨てる） */
export function toAiTry(v: unknown): AiTry | null {
  if (!v || typeof v !== "object") return null;
  const { at, on, result } = v as Record<string, unknown>;
  if (typeof at !== "string" || !Number.isFinite(Date.parse(at))) return null;
  if (typeof on !== "string" || !DAY.test(on)) return null;
  if (typeof result !== "string" || !TRY_RESULTS.has(result)) return null;
  return { at, on, result: result as AiTry["result"] };
}

/** jsonb の1要素を判定として読む。形が崩れていれば null（未知のフィールド・形の違うフィールドは捨てる） */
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
  if (typeof o.by === "string" && BY.has(o.by)) j.by = o.by as Judgment["by"];
  if (typeof o.mentorNote === "string") j.mentorNote = o.mentorNote;
  if (typeof o.aiNote === "string") j.aiNote = o.aiNote;
  if (typeof o.aiVerdict === "string" && AI_VERDICTS.has(o.aiVerdict)) j.aiVerdict = o.aiVerdict as "ok" | "violated";
  if (typeof o.aiMistakeId === "string") j.aiMistakeId = o.aiMistakeId;
  if (o.aiUnknown === true) j.aiUnknown = true;
  if (o.aiNoteReplaced === true) j.aiNoteReplaced = true;
  if (typeof o.aiCopiedFrom === "string") j.aiCopiedFrom = o.aiCopiedFrom;
  if (typeof o.aiModel === "string") j.aiModel = o.aiModel;
  if (typeof o.aiRev === "number" && Number.isInteger(o.aiRev) && o.aiRev >= 0) j.aiRev = o.aiRev;
  if (Array.isArray(o.aiTries)) j.aiTries = o.aiTries.map(toAiTry).filter((t): t is AiTry => t !== null);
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
 * AI の判定を直すとき（設計書 §6.3）: aiVerdict に AI の判定を残す。メンターの判定が AI と同じ（確認）なら
 * AI の理由（note）を残し、違う（訂正）なら aiNote に移して note を消す。空の考察のルール（by: rule）の note は消す。
 * aiTries・aiRev などの記録はそのまま残す。judgedAt を渡すと mentorJudgedAt に残す（画面には出さない）。
 */
export function applyMentorJudgment(
  judgments: unknown,
  maxScore: number,
  input: { criterionId: string; status: "ok" | "violated"; note: string; judgedAt?: string },
): { judgments: unknown[]; score: number; status: GradeResult["status"] } | null {
  if (!Array.isArray(judgments)) return null;
  const index = judgments.findIndex((v) => toJudgment(v)?.criterionId === input.criterionId);
  if (index < 0) return null;
  const before = toJudgment(judgments[index])!;
  const judged: Record<string, unknown> = { ...(judgments[index] as object), status: input.status, by: "mentor" };
  // 判定し直したとき、前のひとことを残さない
  if (input.note) judged.mentorNote = input.note;
  else delete judged.mentorNote;
  // いつメンターが判定したか（あとで「どの操作で変わったか」を確かめられるように残す）
  if (input.judgedAt) judged.mentorJudgedAt = input.judgedAt;

  // AI の判定（初めて直すときは今の status、確認・訂正のあとは残しておいた aiVerdict）
  const aiVerdict =
    before.by === "ai" && before.status !== "pending"
      ? before.status
      : before.by === "mentor"
        ? before.aiVerdict
        : undefined;
  if (aiVerdict !== undefined) {
    judged.aiVerdict = aiVerdict;
    // AI の理由は、AI と同じ判定のあいだは note、違う判定のあいだは aiNote に置く
    const aiReason = before.by === "ai" ? before.note : (before.note ?? before.aiNote);
    delete judged.note;
    delete judged.aiNote;
    if (aiReason !== undefined) {
      if (input.status === aiVerdict) judged.note = aiReason;
      else judged.aiNote = aiReason;
    }
  } else if (before.by === "rule") {
    // 「考察が書かれていません」は、メンターが判定したら合わない
    delete judged.note;
  }

  const next = judgments.map((v, i) => (i === index ? judged : v));
  const valid = next.map(toJudgment).filter((j): j is Judgment => j !== null);
  return { judgments: next, ...scoreFromJudgments(valid, maxScore) };
}
