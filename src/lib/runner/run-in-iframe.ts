import { RUN_TIMEOUT_MS } from "@/config/limits";
import { toDomFacts, type DomProbes } from "@/lib/runner/dom";
import { copySandboxStorage, isSandboxStorage, type SandboxStorage } from "@/lib/runner/sandbox-storage";
import { COLLECT_MESSAGE, RUN_STEP_MESSAGE, SNAPSHOT_MESSAGE, STEP_DONE_MESSAGE, type RunStep, type StepProblem } from "@/lib/runner/steps";
import { buildSrcdoc, RUN_LOG_MESSAGE, RUN_RESULT_MESSAGE, STORAGE_MESSAGE, type RunResult } from "@/lib/runner/srcdoc";

// このモジュールは読み込んだだけでは document / window に触れない（サーバーで評価されても安全）。

/** container ごとの実行中のラン。新しい実行を始めたら前のものを止める。 */
const activeRuns = new WeakMap<HTMLElement, () => void>();

function newRunId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function toStringList(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x)) : [];
}

export type Files = { html: string; css: string; js: string };

export interface RunOptions {
  timeoutMs?: number;
  probes?: DomProbes | null;
  /** iframe の localStorage の最初の中身。無ければ空 */
  storage?: SandboxStorage;
  /** 受け取ってよい中身が届くたびに呼ぶ */
  onStorage?: (items: SandboxStorage) => void;
  /** 最初の結果のあとに増えた console 出力（前に届いたあとの増えた分だけ）が届くたびに呼ぶ。最初の結果は変えない */
  onLateOutput?: (out: { logs: string[]; errors: string[] }) => void;
}

export interface IframeRun {
  result: Promise<RunResult>;
  stop: () => void;
  /** 最後に受け取った中身（まだ無ければ opts.storage ?? {}）の写し */
  storage: () => SandboxStorage;
  /** fill か click を1つ行う。問題が無ければ null。stop() されたら reject */
  step: (step: Extract<RunStep, { kind: "fill" | "click" }>) => Promise<StepProblem | null>;
  /** iframe の「今の」出力（読み込みからの全部。上限は今のまま） */
  collect: () => Promise<{ logs: string[]; errors: string[]; bodyText: string }>;
}

type Snapshot = { logs: string[]; errors: string[]; bodyText: string };
interface Pending<T> {
  resolve: (v: T) => void;
  reject: (e: Error) => void;
}

/**
 * 学習者のコードを `sandbox="allow-scripts"` の iframe で動かし、結果を返す。
 * container の中身は新しい iframe に置き換える。
 * opts.probes を渡すと、ブラウザが読んだ HTML と CSS の事実を集めて、結果の `dom` に入れる。
 *
 * メッセージの受け取りは最初の結果のあとも続ける（あとから変わった localStorage の中身も受け取る）。
 * やめるのは stop() と、同じ container で次の実行が始まったとき。
 */
export function runInIframe(container: HTMLElement, files: Files, opts?: RunOptions): IframeRun {
  activeRuns.get(container)?.();

  const timeoutMs = opts?.timeoutMs ?? RUN_TIMEOUT_MS;
  const probes = opts?.probes ?? null;
  const onStorage = opts?.onStorage;
  const onLateOutput = opts?.onLateOutput;
  let stored: SandboxStorage =
    opts?.storage && isSandboxStorage(opts.storage) ? copySandboxStorage(opts.storage) : {};
  const runId = newRunId();
  const iframe = document.createElement("iframe");
  // allow-same-origin は絶対に付けない。
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("title", "実行結果");
  iframe.srcdoc = buildSrcdoc(files, runId, probes, stored);

  let settled = false;
  let stopped = false;
  let resolveResult!: (r: RunResult) => void;
  const result = new Promise<RunResult>((resolve) => {
    resolveResult = resolve;
  });

  // seq は IframeRun ごとの番号。合わない返事は捨てる。
  let nextSeq = 0;
  const pendingSteps = new Map<number, Pending<StepProblem | null>>();
  const pendingCollects = new Map<number, Pending<Snapshot>>();

  const onMessage = (event: MessageEvent) => {
    if (event.source !== iframe.contentWindow || event.source === null) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || data.runId !== runId) return;
    if (data.type === STEP_DONE_MESSAGE) {
      const p = typeof data.seq === "number" ? pendingSteps.get(data.seq) : undefined;
      if (!p) return;
      if (data.problem !== null && data.problem !== "not-found" && data.problem !== "not-input") return;
      pendingSteps.delete(data.seq as number);
      p.resolve(data.problem);
      return;
    }
    if (data.type === SNAPSHOT_MESSAGE) {
      const p = typeof data.seq === "number" ? pendingCollects.get(data.seq) : undefined;
      if (!p) return;
      pendingCollects.delete(data.seq as number);
      p.resolve({
        logs: toStringList(data.logs),
        errors: toStringList(data.errors),
        bodyText: typeof data.bodyText === "string" ? data.bodyText : "",
      });
      return;
    }
    if (data.type === STORAGE_MESSAGE) {
      if (!isSandboxStorage(data.items)) return;
      stored = copySandboxStorage(data.items);
      onStorage?.(copySandboxStorage(stored));
      return;
    }
    if (data.type === RUN_LOG_MESSAGE) {
      onLateOutput?.({ logs: toStringList(data.logs), errors: toStringList(data.errors) });
      return;
    }
    if (data.type !== RUN_RESULT_MESSAGE) return;
    const r: RunResult = {
      logs: toStringList(data.logs),
      errors: toStringList(data.errors),
      bodyText: typeof data.bodyText === "string" ? data.bodyText : "",
      timedOut: false,
    };
    if (probes) r.dom = toDomFacts(data.dom, probes);
    settle(r);
  };

  /** 最初の結果を返す。メッセージの受け取りは続ける（やめるのは stop だけ） */
  function settle(r: RunResult) {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolveResult(r);
  }

  function stop() {
    if (!stopped) {
      stopped = true;
      window.removeEventListener("message", onMessage);
      if (activeRuns.get(container) === stop) activeRuns.delete(container);
      iframe.remove();
      const err = new Error("stopped");
      for (const p of pendingSteps.values()) p.reject(err);
      for (const p of pendingCollects.values()) p.reject(err);
      pendingSteps.clear();
      pendingCollects.clear();
    }
    settle({ logs: [], errors: [], bodyText: "", timedOut: true });
  }

  window.addEventListener("message", onMessage);
  const timer = setTimeout(stop, timeoutMs);
  activeRuns.set(container, stop);
  container.replaceChildren(iframe);

  function ask<T>(pending: Map<number, Pending<T>>, message: Record<string, unknown>): Promise<T> {
    if (stopped) return Promise.reject(new Error("stopped"));
    const seq = nextSeq++;
    return new Promise<T>((resolve, reject) => {
      pending.set(seq, { resolve, reject });
      iframe.contentWindow?.postMessage({ ...message, seq }, "*");
    });
  }

  return {
    result,
    stop,
    storage: () => copySandboxStorage(stored),
    step: (step) => ask(pendingSteps, { type: RUN_STEP_MESSAGE, step }),
    collect: () => ask(pendingCollects, { type: COLLECT_MESSAGE }),
  };
}
