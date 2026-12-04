import { RUN_TIMEOUT_MS } from "@/config/limits";
import { toDomFacts, type DomProbes } from "@/lib/runner/dom";
import { buildSrcdoc, RUN_RESULT_MESSAGE, type RunResult } from "@/lib/runner/srcdoc";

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

/**
 * 学習者のコードを `sandbox="allow-scripts"` の iframe で動かし、結果を返す。
 * container の中身は新しい iframe に置き換える。
 * opts.probes を渡すと、ブラウザが読んだ HTML と CSS の事実を集めて、結果の `dom` に入れる。
 */
export function runInIframe(
  container: HTMLElement,
  files: { html: string; css: string; js: string },
  opts?: { timeoutMs?: number; probes?: DomProbes | null },
): { result: Promise<RunResult>; stop: () => void } {
  activeRuns.get(container)?.();

  const timeoutMs = opts?.timeoutMs ?? RUN_TIMEOUT_MS;
  const probes = opts?.probes ?? null;
  const runId = newRunId();
  const iframe = document.createElement("iframe");
  // allow-same-origin は絶対に付けない。
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("title", "実行結果");
  iframe.srcdoc = buildSrcdoc(files, runId, probes);

  let settled = false;
  let resolveResult!: (r: RunResult) => void;
  const result = new Promise<RunResult>((resolve) => {
    resolveResult = resolve;
  });

  const onMessage = (event: MessageEvent) => {
    if (event.source !== iframe.contentWindow || event.source === null) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || data.type !== RUN_RESULT_MESSAGE || data.runId !== runId) return;
    const r: RunResult = {
      logs: toStringList(data.logs),
      errors: toStringList(data.errors),
      bodyText: typeof data.bodyText === "string" ? data.bodyText : "",
      timedOut: false,
    };
    if (probes) r.dom = toDomFacts(data.dom, probes);
    settle(r);
  };

  function settle(r: RunResult) {
    if (settled) return;
    settled = true;
    window.removeEventListener("message", onMessage);
    clearTimeout(timer);
    if (activeRuns.get(container) === stop) activeRuns.delete(container);
    resolveResult(r);
  }

  function stop() {
    iframe.remove();
    settle({ logs: [], errors: [], bodyText: "", timedOut: true });
  }

  window.addEventListener("message", onMessage);
  const timer = setTimeout(stop, timeoutMs);
  activeRuns.set(container, stop);
  container.replaceChildren(iframe);

  return { result, stop };
}
