"use client";

import { useEffect, useRef, useState } from "react";
import type { ProjectFiles } from "@/lib/project/files";
import { buildPreviewHtml } from "@/lib/project/preview";
import { runInIframe } from "@/lib/runner/run-in-iframe";
import type { RunResult } from "@/lib/runner/srcdoc";
import { RUN_TEXT, runErrorText } from "@/lib/screen-text";
import { useSandboxStorage } from "@/lib/use-sandbox-storage";

/** プレビューの localStorage を本物の localStorage に残すときのキー（ユーザーごと） */
export const PROJECT_SANDBOX_KEY = "project:1";

/** 見つからないファイルのお知らせ（プレビューの上に出す）。無ければ何も出さない */
export function MissingFiles({ missing }: { missing: string[] }) {
  if (missing.length === 0) return null;
  return (
    <div role="alert" className="rounded border-2 border-warn bg-surface-raised px-3 py-2 text-sm">
      <p className="font-bold text-warn">見つからないファイル: {missing.join(", ")}</p>
      <p className="mt-1">
        ファイルの名前と、<code>&lt;link href&gt;</code>・<code>&lt;script src&gt;</code>・<code>import</code>
        に書いた名前が同じか確かめてください（大文字・小文字やフォルダ名も同じにします）。
      </p>
    </div>
  );
}

type RunState = { kind: "idle" } | { kind: "running" } | { kind: "done"; result: RunResult };
type Late = { logs: string[]; errors: string[] };

/**
 * プレビュー。「実行」で今の中身を sandbox の iframe に表示する。
 * storageKey は、プレビューの localStorage を残すときのキー（省けば学習者のプロジェクトの PROJECT_SANDBOX_KEY）
 */
export function PreviewPane({
  userId,
  getFiles,
  storageKey = PROJECT_SANDBOX_KEY,
}: {
  userId: string;
  getFiles: () => ProjectFiles;
  storageKey?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const seq = useRef(0);
  const [missing, setMissing] = useState<string[]>([]);
  const [state, setState] = useState<RunState>({ kind: "idle" });
  const [late, setLate] = useState<Late>({ logs: [], errors: [] });
  const sandbox = useSandboxStorage(userId, storageKey);

  async function run() {
    const container = containerRef.current;
    if (!container) return;
    const mySeq = ++seq.current;
    const preview = buildPreviewHtml(getFiles());
    setMissing(preview.missing);
    setLate({ logs: [], errors: [] });
    let shown = false;
    const { result, stop } = runInIframe(
      container,
      { html: preview.html, css: "", js: "" },
      {
        storage: sandbox.read(),
        onStorage: sandbox.write,
        onLateOutput: (out) => {
          if (mySeq !== seq.current || !shown) return;
          if (out.logs.length === 0 && out.errors.length === 0) return;
          setLate((prev) => ({ logs: [...prev.logs, ...out.logs], errors: [...prev.errors, ...out.errors] }));
        },
      },
    );
    stopRef.current = stop;
    setState({ kind: "running" });
    const r = await result;
    if (mySeq !== seq.current) return;
    shown = true;
    setState({ kind: "done", result: r });
  }

  function clearSaved() {
    stopRef.current?.();
    stopRef.current = null;
    seq.current++;
    setState({ kind: "idle" });
    sandbox.clear();
  }

  // 画面を離れたら動いているコードを止める
  useEffect(() => () => stopRef.current?.(), []);

  return (
    <section aria-labelledby="preview-heading" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="preview-heading" className="mr-auto text-lg font-bold">
          プレビュー
        </h2>
        <button type="button" onClick={run} className="btn btn-secondary min-h-11 px-6">
          {state.kind === "idle" ? "実行" : "もう一度実行"}
        </button>
      </div>
      <MissingFiles missing={missing} />
      <div className="relative">
        <div
          ref={containerRef}
          role="region"
          aria-label="プレビューの画面"
          className="h-96 overflow-hidden rounded border-4 border-surface-line bg-white [&>iframe]:h-full [&>iframe]:w-full"
        />
        {state.kind === "idle" && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-gray-700">
            「実行」を押すと、ここに index.html の画面が出ます
          </p>
        )}
      </div>
      <p className="meta">
        プレビューの中でフォームを送ることはできません（ページの移動を止めています）。ボタンの動きは JavaScript で作ります。
      </p>
      <h3 id="preview-output-heading" className="font-bold">
        出力
      </h3>
      <div
        role="log"
        aria-labelledby="preview-output-heading"
        aria-live="polite"
        className="panel max-h-48 min-h-16 overflow-auto p-3 font-mono text-sm leading-relaxed whitespace-pre-wrap break-words"
      >
        <Output state={state} late={late} />
      </div>
      {sandbox.hasSaved && (
        <button type="button" onClick={clearSaved} className="btn btn-secondary min-h-11">
          プレビューに保存されたデータを消す
        </button>
      )}
    </section>
  );
}

function Output({ state, late }: { state: RunState; late: Late }) {
  if (state.kind === "idle") return <span className="text-fg-muted">console.log の出力とエラーがここに出ます</span>;
  if (state.kind === "running") return <span className="text-fg-muted">実行しています…</span>;
  if (state.result.timedOut) return <span className="text-ng">{RUN_TEXT.timedOut}</span>;
  const logs = [...state.result.logs, ...late.logs];
  const errors = [...state.result.errors, ...late.errors];
  if (logs.length === 0 && errors.length === 0) return <span className="text-fg-muted">{RUN_TEXT.empty}</span>;
  return (
    <>
      {logs.map((line, i) => (
        <div key={`log-${i}`}>{line === "" ? " " : line}</div>
      ))}
      {errors.map((e, i) => (
        <div key={`err-${i}`} className="text-ng">
          {runErrorText(e)}
        </div>
      ))}
    </>
  );
}
