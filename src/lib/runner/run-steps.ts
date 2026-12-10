import { RUN_STEP_SETTLE_MS, RUN_STEPS_FINAL_WAIT_MS, RUN_STEPS_TIMEOUT_MS } from "@/config/limits";
import type { DomProbes } from "@/lib/runner/dom";
import { runInIframe, type Files, type IframeRun, type RunOptions } from "@/lib/runner/run-in-iframe";
import type { RunResult } from "@/lib/runner/srcdoc";
import { stepProblemError, type RunStep } from "@/lib/runner/steps";

// このモジュールは読み込んだだけでは document / window に触れない（サーバーで評価されても安全）。

/** RunResult.errors の件数の上限（iframe の中の MAX_ENTRIES と同じ） */
const MAX_ERRORS = 200;

const TIMED_OUT: RunResult = { logs: [], errors: [], bodyText: "", timedOut: true };

/** 全体の時間切れ・stop()・同じ箱の次の実行で、台本を途中でやめるときに投げる */
class Aborted extends Error {}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 台本（steps）どおりに操作しながら学習者のコードを動かし、結果を1つ返す（spec §5.1.1）。
 * - logs・bodyText は最後の iframe の今の中身、errors は全部の iframe の分（+ 手の問題の文）、dom は最初の iframe のもの。
 * - wait は、iframe に何も送らず、親の側で ms だけ待つ（時間のかかる処理が終わるのを待つ）。
 * - reload は、今の iframe の保存の中身を新しい iframe に渡して、同じコードで読みこみ直す。中身はメモリだけで受け渡す。
 * - 全体が timeoutMs を超えるか、どれかの iframe の最初の結果が時間切れか、stop()（同じ箱の次の実行を含む）なら、
 *   今の iframe を消して timedOut: true。
 */
export function runWithSteps(
  container: HTMLElement,
  files: Files,
  steps: RunStep[],
  opts?: { probes?: DomProbes | null; timeoutMs?: number; onLateOutput?: RunOptions["onLateOutput"] },
): { result: Promise<RunResult>; stop: () => void } {
  const onLateOutput = opts?.onLateOutput;
  let current: IframeRun = runInIframe(container, files, { probes: opts?.probes ?? null, storage: {}, onLateOutput });
  let finished = false;
  let resolveResult!: (r: RunResult) => void;
  const result = new Promise<RunResult>((resolve) => {
    resolveResult = resolve;
  });

  function finish(r: RunResult) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    resolveResult(r);
  }

  /** 台本をやめて timedOut にする。終わったあとに呼ばれたら、最後の iframe を消すだけ */
  function stop() {
    current.stop();
    finish(TIMED_OUT);
  }

  const timer = setTimeout(stop, opts?.timeoutMs ?? RUN_STEPS_TIMEOUT_MS);

  /** iframe の最初の結果を待つ。時間切れ（stop を含む）ならやめる */
  async function firstResult(run: IframeRun): Promise<RunResult> {
    const r = await run.result;
    if (r.timedOut || finished) throw new Aborted();
    return r;
  }

  /** step・collect を待つ。stop() で reject されたら、または待つ間に終わっていたらやめる */
  async function ask<T>(p: Promise<T>): Promise<T> {
    let v: T;
    try {
      v = await p;
    } catch {
      throw new Aborted();
    }
    if (finished) throw new Aborted();
    return v;
  }

  async function settle(ms: number) {
    await wait(ms);
    if (finished) throw new Aborted();
  }

  async function play(): Promise<RunResult> {
    const first = await firstResult(current);
    const earlierErrors: string[] = [];
    let problem: string | null = null;

    for (const step of steps) {
      if (step.kind === "reload") {
        const out = await ask(current.collect());
        earlierErrors.push(...out.errors);
        const storage = current.storage();
        // 同じ箱で新しい iframe を動かす（前の iframe は runInIframe が止めて消す）
        current = runInIframe(container, files, { probes: null, storage, onLateOutput });
        await firstResult(current);
        continue;
      }
      if (step.kind === "wait") {
        await settle(step.ms);
        continue;
      }
      const p = await ask(current.step(step));
      await settle(RUN_STEP_SETTLE_MS);
      if (p !== null) {
        problem = stepProblemError(p, step.selector);
        break;
      }
    }

    await settle(RUN_STEPS_FINAL_WAIT_MS);
    const last = await ask(current.collect());
    // 手の問題の文は、上限まで errors があっても必ず最後に残す（spec §5.1.1）
    const errors = [...earlierErrors, ...last.errors].slice(0, problem === null ? MAX_ERRORS : MAX_ERRORS - 1);
    if (problem !== null) errors.push(problem);

    const r: RunResult = { logs: last.logs, errors, bodyText: last.bodyText, timedOut: false };
    if (first.dom) r.dom = first.dom;
    return r;
  }

  play().then(finish, (e: unknown) => {
    if (!(e instanceof Aborted)) console.error(e);
    stop();
  });

  return { result, stop };
}
