import type { Assignment } from "@/lib/content/schema";
import { runCheck, type CheckInput, type CheckStatus } from "./checks";
import { withAiResult } from "./ai-tries";

/** AI の採点ができなかった理由（設計書 §6.2・§8.1） */
export type AiFailReason =
  | "no_key"
  | "daily_cap"
  | "rate_limited_minute"
  | "rate_limited_day"
  | "timeout"
  | "error"
  | "invalid"
  | "guarded";
/** AI の試行の記録 1 件。at＝ISO の時刻（UTC）、on＝at を日本時間にした YYYY-MM-DD */
export interface AiTry {
  at: string;
  on: string;
  result: "running" | "ok" | AiFailReason;
}

export interface Judgment {
  criterionId: string;
  condition: string;
  /** 基準に label があるときだけ入る（古い提出の判定には無い） */
  label?: string;
  explain: string;
  deduct: number;
  status: CheckStatus;
  note?: string;
  /** だれが判定したか。mentor＝メンター、ai＝AI、rule＝考察が空のとき（AI を呼ばずに決めた） */
  by?: "mentor" | "ai" | "rule";
  /** メンターのひとこと（空なら入らない） */
  mentorNote?: string;
  /** メンターが AI と違う判定にしたとき、AI のひとことをここに移す */
  aiNote?: string;
  /** メンターが判定する前の AI の判定（訂正の記録） */
  aiVerdict?: "ok" | "violated";
  /** AI が選んだ保存庫の例の id */
  aiMistakeId?: string;
  /** ✗ なのに、どの候補にも当たらなかった（未知の間違い） */
  aiUnknown?: true;
  /** AI のひとことが使えず、決まった文にした */
  aiNoteReplaced?: true;
  /** 前の提出の判定を写した。前の提出の id */
  aiCopiedFrom?: string;
  /** 判定したモデル（環境変数の値をそのまま） */
  aiModel?: string;
  /** AI が書くたびに 1 増える。比べて書くための印 */
  aiRev?: number;
  /** 試行の記録 */
  aiTries?: AiTry[];
}
/** AI の判定 1 つ分（AI の出力を確かめたあとの形） */
export interface AiVerdict {
  criterionId: string;
  status: "ok" | "violated";
  note: string;
  mistakeId: string | null;
  unknown: boolean;
  noteReplaced: boolean;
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

/**
 * AI の判定を judgments に入れ、点数と状態を計算し直す（純関数）。
 * 対象は pending で by の無い要素のうち、verdicts に判定のあるものだけ。by のある要素（mentor・rule）には触らない。
 * 対象には予約の running を tried で置きかえ、aiRev を 1 増やす（withAiResult）。
 */
export function applyAiJudgments(
  judgments: Judgment[],
  maxScore: number,
  verdicts: AiVerdict[],
  tried: AiTry,
  model: string,
): Pick<GradeResult, "judgments" | "score" | "status"> {
  const byId = new Map(verdicts.map((v) => [v.criterionId, v]));
  const targetIds = judgments
    .filter((j) => j.status === "pending" && j.by === undefined && byId.has(j.criterionId))
    .map((j) => j.criterionId);
  const targets = new Set(targetIds);
  const next = withAiResult(judgments, targetIds, tried).map((j) => {
    if (!targets.has(j.criterionId)) return j;
    const v = byId.get(j.criterionId)!;
    const out: Judgment = { ...j, status: v.status, by: "ai", note: v.note, aiModel: model };
    delete out.aiMistakeId;
    delete out.aiUnknown;
    delete out.aiNoteReplaced;
    if (v.mistakeId !== null) out.aiMistakeId = v.mistakeId;
    if (v.unknown) out.aiUnknown = true;
    if (v.noteReplaced) out.aiNoteReplaced = true;
    return out;
  });
  return { judgments: next, ...scoreFromJudgments(next, maxScore) };
}
