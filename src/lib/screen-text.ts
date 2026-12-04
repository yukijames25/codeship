import type { CheckStatus } from "@/lib/grading/checks";
import { LOOP_LIMIT_ERROR } from "@/lib/runner/srcdoc";

/** 画面と学習者シミュレータ（npm run sim）で共有する文言。純粋関数と定数だけ（React なし） */

export function scoreLabel(r: { score: number; maxScore: number; status: "graded" | "partial" }): string {
  return r.status === "partial"
    ? `暫定 ${r.score}/${r.maxScore}点（考察の採点は準備中です）`
    : `${r.score}/${r.maxScore}点`;
}

export const JUDGMENT_LABEL = {
  ok: "✓ できています",
  pending: "保留",
  violated: "✗ できていません",
} as const;

/** 判定の行の本文。減点の行は条件（否定の文）、ok・保留の行は肯定の label（無い古い判定は条件） */
export function judgmentText(j: { status: CheckStatus; condition: string; label?: string }): string {
  return j.status === "violated" ? j.condition : (j.label ?? j.condition);
}

export function runErrorText(error: string): string {
  return error === LOOP_LIMIT_ERROR ? "ループが長すぎたので止めました（無限ループになっていませんか？）" : error;
}

/** 課題画面の実行結果 */
export const RUN_TEXT = {
  timedOut: "実行に時間がかかりすぎたので止めました",
  empty: "（出力はありません）",
} as const;

/** 解説の「試してみよう」 */
export const TRY_TEXT = {
  timedOut: "時間がかかりすぎたので止めました。",
  empty: "表示するものはありませんでした。",
} as const;

export function dayHeading(day: number, kind: "course" | "lesson"): string {
  if (day === 0) return "はじめに";
  return kind === "course" ? `${day}日目の目安` : `${day}日目の解説`;
}

export function progressLabel(p: {
  bestScore: number | null;
  maxScore: number;
  latestStatus: "graded" | "partial" | null;
}): string {
  if (p.bestScore === null) return "未提出";
  return `最高点 ${p.bestScore}/${p.maxScore}${p.latestStatus === "partial" ? "（暫定）" : ""}`;
}
