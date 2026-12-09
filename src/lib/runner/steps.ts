/** 課題ファイルの run_steps（操作の台本）の1手 */
export type RunStep =
  | { kind: "fill"; selector: string; value: string }
  | { kind: "click"; selector: string }
  | { kind: "reload" }
  /** 親の側で待つだけ（iframe には送らない）。時間のかかる処理が終わるのを待つ */
  | { kind: "wait"; ms: number };

/** 親 → iframe: 1手を行う */
export const RUN_STEP_MESSAGE = "codeship:run-step";
/** iframe → 親: 1手が終わった */
export const STEP_DONE_MESSAGE = "codeship:step-done";
/** 親 → iframe: いまの本文と出力を集める */
export const COLLECT_MESSAGE = "codeship:collect";
/** iframe → 親: 台本のあとの本文と出力 */
export const SNAPSHOT_MESSAGE = "codeship:run-snapshot";

export type StepProblem = "not-found" | "not-input";

export function stepProblemError(problem: StepProblem, selector: string): string {
  return problem === "not-found"
    ? `自動の操作: \`${selector}\` が見つかりませんでした`
    : `自動の操作: \`${selector}\` は入力欄ではありませんでした`;
}
