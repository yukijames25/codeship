import type { DomProbes } from "@/lib/runner/dom";
import { runInIframe, type Files, type RunOptions } from "@/lib/runner/run-in-iframe";
import { runWithSteps } from "@/lib/runner/run-steps";
import type { RunResult } from "@/lib/runner/srcdoc";
import type { RunStep } from "@/lib/runner/steps";

export { runInIframe };

/** 提出のときの実行。いつも空の箱から始め、本物の localStorage を読まず書かない */
export function runForSubmission(
  container: HTMLElement,
  files: Files,
  opts: { probes: DomProbes | null; runSteps: RunStep[] | null; onLateOutput?: RunOptions["onLateOutput"] },
): { result: Promise<RunResult>; stop: () => void } {
  const { probes, runSteps, onLateOutput } = opts;
  if (runSteps === null || runSteps.length === 0) {
    const run = runInIframe(container, files, { probes, storage: {}, onLateOutput });
    return { result: run.result, stop: run.stop };
  }
  return runWithSteps(container, files, runSteps, { probes, onLateOutput });
}
