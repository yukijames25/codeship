import { runInIframe, type RunOptions } from "@/lib/runner/run-in-iframe";
import type { SandboxStorage } from "@/lib/runner/sandbox-storage";
import type { RunResult } from "@/lib/runner/srcdoc";

export interface TryFilesLike {
  html: string;
  css: string;
  js: string;
}

/** 見た目を出す iframe を見せる必要があるか（HTML か CSS があるとき） */
export function hasVisiblePreview(files: TryFilesLike): boolean {
  return files.html.trim() !== "" || files.css.trim() !== "";
}

/**
 * 解説の「動かしてみる」を1回動かす。container ごとに自分の実行を持つので、
 * 同じページの別の例には影響しない。iframe は runInIframe のもの（sandbox="allow-scripts" のみ）で、
 * 動かしたあとも container に残るので、そのまま見た目のプレビューになる。
 */
export function runTryExample(
  container: HTMLElement,
  files: TryFilesLike,
  opts?: {
    timeoutMs?: number;
    storage?: SandboxStorage;
    onStorage?: (s: SandboxStorage) => void;
    onLateOutput?: RunOptions["onLateOutput"];
  },
): { result: Promise<RunResult>; stop: () => void } {
  return runInIframe(container, files, opts);
}
