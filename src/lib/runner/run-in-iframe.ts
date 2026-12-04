import { RUN_TIMEOUT_MS } from "@/config/limits";
import { toDomFacts, type DomProbes } from "@/lib/runner/dom";
import { copySandboxStorage, isSandboxStorage, type SandboxStorage } from "@/lib/runner/sandbox-storage";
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

  const onMessage = (event: MessageEvent) => {
    if (event.source !== iframe.contentWindow || event.source === null) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || data.runId !== runId) return;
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
    }
    settle({ logs: [], errors: [], bodyText: "", timedOut: true });
  }

  window.addEventListener("message", onMessage);
  const timer = setTimeout(stop, timeoutMs);
  activeRuns.set(container, stop);
  container.replaceChildren(iframe);

  return { result, stop, storage: () => copySandboxStorage(stored) };
}
