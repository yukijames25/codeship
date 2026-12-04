"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { EditorLanguage } from "@/app/_components/code-editor";
import type { TryFiles } from "@/lib/content/try-block";
import { hasVisiblePreview, runTryExample } from "@/lib/runner/run-try-example";
import { LOOP_LIMIT_ERROR } from "@/lib/runner/srcdoc";

// CodeMirror はブラウザだけで動かす
const CodeEditor = dynamic(() => import("@/app/_components/code-editor"), {
  ssr: false,
  loading: () => <div className="p-3 text-sm text-fg-muted">エディタを読み込んでいます…</div>,
});

const TABS: { key: EditorLanguage; label: string }[] = [
  { key: "html", label: "HTML" },
  { key: "css", label: "CSS" },
  { key: "js", label: "JS" },
];

interface Output {
  logs: string[];
  errors: string[];
  timedOut: boolean;
}

function errorText(error: string): string {
  return error === LOOP_LIMIT_ERROR ? "ループが長すぎたので止めました（無限ループになっていませんか？）" : error;
}

/** 解説の中で書き換えて動かせる例。編集内容はこの画面の中だけで、どこにも保存しない。 */
export function TryExample({ initial }: { initial: TryFiles }) {
  const tabs = TABS.filter((t) => initial[t.key] !== "");
  const [files, setFiles] = useState<TryFiles>(initial);
  const [tab, setTab] = useState<EditorLanguage>(tabs[0]?.key ?? "js");
  const [output, setOutput] = useState<Output | null>(null);
  const [running, setRunning] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  // 古い実行の結果が新しい実行の結果を上書きしないための番号
  const runNo = useRef(0);

  useEffect(() => () => stopRef.current?.(), []);

  async function run() {
    const container = previewRef.current;
    if (!container) return;
    const mine = ++runNo.current;
    setRunning(true);
    const handle = runTryExample(container, files);
    stopRef.current = handle.stop;
    const result = await handle.result;
    if (mine !== runNo.current) return;
    setOutput({ logs: result.logs, errors: result.errors, timedOut: result.timedOut });
    setRunning(false);
  }

  const showPreview = output !== null && hasVisiblePreview(files);

  return (
    <div data-try-example="" className="not-prose my-4 rounded border border-line-strong bg-surface-raised">
      <div role="tablist" aria-label="コードの種類" className="flex gap-1 border-b border-line px-2 pt-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-t px-3 py-1 text-sm ${tab === t.key ? "bg-surface-line font-bold" : "underline hover:bg-surface-line"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.key} role="tabpanel" hidden={tab !== t.key}>
          <CodeEditor
            language={t.key}
            label={`${t.label} のコード`}
            value={files[t.key]}
            onChange={(v) => setFiles((f) => ({ ...f, [t.key]: v }))}
            height="10rem"
          />
        </div>
      ))}
      <div className="flex gap-2 border-t border-line p-2">
        <button
          type="button"
          onClick={run}
          disabled={running}
          className="rounded bg-accent px-3 py-1 text-sm font-bold text-on-accent hover:bg-accent-hover disabled:opacity-60"
        >
          動かしてみる
        </button>
        <button
          type="button"
          onClick={() => {
            setFiles(initial);
          }}
          className="rounded border border-line-strong px-3 py-1 text-sm"
        >
          元に戻す
        </button>
      </div>
      <div aria-live="polite" className="space-y-2 border-t border-line p-2 text-sm">
        {output === null ? (
          <p className="text-fg-muted">「動かしてみる」を押すと、ここに結果が出ます。</p>
        ) : (
          <>
            {output.timedOut && <p role="alert">時間がかかりすぎたので止めました。</p>}
            {output.errors.map((e, i) => (
              <p key={`e${i}`} role="alert" className="text-ng">
                {errorText(e)}
              </p>
            ))}
            {output.logs.length > 0 && (
              <pre className="overflow-auto rounded border border-line bg-surface p-2">{output.logs.join("\n")}</pre>
            )}
            {output.logs.length === 0 && output.errors.length === 0 && !output.timedOut && !showPreview && (
              <p className="text-fg-muted">表示するものはありませんでした。</p>
            )}
          </>
        )}
        {/* runInIframe が sandbox="allow-scripts" の iframe をここに置く。同じ iframe が見た目のプレビューになる */}
        <div
          ref={previewRef}
          hidden={!showPreview}
          className="[&_iframe]:h-48 [&_iframe]:w-full [&_iframe]:rounded [&_iframe]:border-4 [&_iframe]:border-surface-line [&_iframe]:bg-white"
        />
      </div>
    </div>
  );
}
