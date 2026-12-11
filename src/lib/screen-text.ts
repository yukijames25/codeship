import type { CheckStatus } from "@/lib/grading/checks";
import type { ReflectionAiState } from "@/lib/grading/reflection-state";
import { LOOP_LIMIT_ERROR } from "@/lib/runner/srcdoc";
import type { RunStep } from "@/lib/runner/steps";

/** 画面と学習者シミュレータ（npm run sim）で共有する文言。純粋関数と定数だけ（React なし） */

/**
 * 点数の見出し。暫定のときは、考察の AI の状態（設計書 §7.2）で文を出し分ける。
 * ai を省いたとき（シミュレータ）・none・mentor は、メンターが読む今の文
 */
export function scoreLabel(
  r: { score: number; maxScore: number; status: "graded" | "partial" },
  ai?: ReflectionAiState,
): string {
  if (r.status !== "partial") return `${r.score}/${r.maxScore}点`;
  const head = `暫定 ${r.score}/${r.maxScore}点`;
  switch (ai?.kind) {
    case "minute":
      return `${head}。AI が混んでいて、考察はまだ採点できていません。1 分ほど待ってから［${REFLECTION_RETRY_BUTTON}］を押してください`;
    case "day":
      return `${head}。今日は考察の自動の採点ができません。明日もう一度押すか、メンターが読むのを待ってください`;
    case "retry":
      return `${head}。考察の採点がまだです。［${REFLECTION_RETRY_BUTTON}］を押してください`;
    case "running":
      return `${head}。${REFLECTION_GRADING}`;
    default:
      return `${head}（考察はメンターが読んで判定します）`;
  }
}

/** AI が判定した考察の行に付ける印 */
export const AI_JUDGED_LABEL = "AI が読みました";
/** AI が ✗ にした考察の行に、学習者向けに出す文 */
export const AI_VIOLATED_HINT = "AI の判定です。おかしいと思ったら、メンターに伝えてください";
/** 考察をもう一度 AI に採点してもらうボタン */
export const REFLECTION_RETRY_BUTTON = "考察をもう一度採点する";
/** 採点を待っている間の表示（考察を AI が読む提出の送信中・再採点の間） */
export const REFLECTION_GRADING = "採点しています…";
/** AI を呼ばない提出を送っている間の表示 */
export const SUBMITTING = "提出しています…";

/**
 * 提出ボタンの送信中の文。課題に AI が読む基準があり、考察が空白だけでないときだけ「採点しています…」。
 * （前の提出の判定を写すときも「採点しています…」のまま。画面からは分からないため）
 */
export function submittingLabel(hasAiCriterion: boolean, reflection: string): string {
  return hasAiCriterion && reflection.trim() !== "" ? REFLECTION_GRADING : SUBMITTING;
}

export const JUDGMENT_LABEL = {
  ok: "✓ できています",
  pending: "保留",
  violated: "✗ できていません",
} as const;

/** メンターが判定を書きかえた行に付ける印 */
export const MENTOR_JUDGED_LABEL = "メンターが判定";

/** 判定の行の本文。減点の行は条件（否定の文）、ok・保留の行は肯定の label（無い古い判定は条件） */
export function judgmentText(j: { status: CheckStatus; condition: string; label?: string }): string {
  return j.status === "violated" ? j.condition : (j.label ?? j.condition);
}

export function runErrorText(error: string): string {
  return error === LOOP_LIMIT_ERROR ? "ループが長すぎたので止めました（無限ループになっていませんか？）" : error;
}

/** 考察の AI 採点のひとことが使えなかったとき（長すぎる・書き写し等）に代わりに出す決まった文 */
export const REFLECTION_FALLBACK_NOTE = {
  ok: "考察が、課題と自分のコードに合っています。",
  violated: "考察が、問いや自分のコードと合っていないところがあります。問いをもう一度読んでみましょう。",
} as const;

/** 課題画面の実行結果 */
export const RUN_TEXT = {
  timedOut: "実行に時間がかかりすぎたので止めました",
  empty: "（出力はありません）",
} as const;

/** 提出の結果の上に出す、台本（run_steps）の説明の見出し */
export const RUN_STEPS_NOTICE = "採点のために、自動で入力してボタンを押しました";

/** 採点結果に ✗ の行があるとき、結果の下に出す次の一歩 */
export const FIX_AND_RESUBMIT = "✗ の行を直して、もう一度「提出」できます";

/** 台本の1手を1行の説明にする（セレクタは `コード` で囲む） */
export function runStepsText(steps: RunStep[]): string[] {
  return steps.map((step) => {
    switch (step.kind) {
      case "fill":
        return `\`${step.selector}\` に「${step.value}」と入力`;
      case "click":
        return `\`${step.selector}\` を押す`;
      case "reload":
        return "もう一度「実行」する（保存したデータはそのまま）";
      case "wait":
        return `${step.ms / 1000}秒待つ`;
    }
  });
}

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
  attempts?: number;
}): string {
  if (p.bestScore === null) return "未提出";
  const best = `最高点 ${p.bestScore}/${p.maxScore}${p.latestStatus === "partial" ? "（暫定）" : ""}`;
  return p.attempts ? `${best}・提出${p.attempts}回` : best;
}
