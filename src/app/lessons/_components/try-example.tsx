"use client";

import dynamic from "next/dynamic";
import { useEffect, useId, useRef, useState } from "react";
import type { EditorLanguage } from "@/app/_components/code-editor";
import type { TryFiles } from "@/lib/content/try-block";
import type { SandboxStorage } from "@/lib/runner/sandbox-storage";
import { hasVisiblePreview, runTryExample } from "@/lib/runner/run-try-example";
import { TRY_TEXT, runErrorText } from "@/lib/screen-text";

// CodeMirror はブラウザだけで動かす
const CodeEditor = dynamic(() => import("@/app/_components/code-editor"), {
  ssr: false,
  loading: () => <div className="meta p-3">エディタを読み込んでいます…</div>,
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


/** 解説の中で書き換えて動かせる例。編集内容はこの画面の中だけで、どこにも保存しない。 */
export function TryExample({ initial }: { initial: TryFiles }) {
  const tabs = TABS.filter((t) => initial[t.key] !== "");
  const [files, setFiles] = useState<TryFiles>(initial);
  const [tab, setTab] = useState<EditorLanguage>(tabs[0]?.key ?? "js");
  const [output, setOutput] = useState<Output | null>(null);
  const [running, setRunning] = useState(false);
  // 1つの解説に例がいくつも並ぶので、タブとパネルの id は例ごとに分ける
  const uid = useId();
  const previewRef = useRef<HTMLDivElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  // 古い実行の結果が新しい実行の結果を上書きしないための番号
  const runNo = useRef(0);
  // この例の iframe の localStorage の中身。ページの中だけで持ち、本物の localStorage には書かない（ページを閉じると消える）
  const storageRef = useRef<SandboxStorage>({});
  // 今の実行の結果を出したあとか。それより前に届いた出力は足さない（結果の logs・errors に入っている）
  const resultShown = useRef(false);

  useEffect(() => () => stopRef.current?.(), []);

  async function run() {
    const container = previewRef.current;
    if (!container) return;
    const mine = ++runNo.current;
    resultShown.current = false;
    setRunning(true);
    const handle = runTryExample(container, files, {
      storage: storageRef.current,
      onStorage: (s) => {
        storageRef.current = s;
      },
      onLateOutput: (out) => {
        if (mine !== runNo.current || !resultShown.current) return;
        if (out.logs.length === 0 && out.errors.length === 0) return;
        setOutput((prev) =>
          prev && {
            ...prev,
            logs: [...prev.logs, ...out.logs],
            errors: [...prev.errors, ...out.errors],
          },
        );
      },
    });
    stopRef.current = handle.stop;
    const result = await handle.result;
    if (mine !== runNo.current) return;
    resultShown.current = true;
    setOutput({ logs: result.logs, errors: result.errors, timedOut: result.timedOut });
    setRunning(false);
  }

  const showPreview = output !== null && hasVisiblePreview(files);

  return (
    <div data-try-example="" className="rounded border border-line-strong bg-surface-raised">
      <div role="tablist" aria-label="コードの種類" className="flex gap-1 border-b border-line px-3 pt-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`${uid}-tab-${t.key}`}
            aria-controls={`${uid}-panel-${t.key}`}
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`inline-flex min-h-8 pointer-coarse:min-h-11 items-center rounded-t px-3 text-sm ${tab === t.key ? "bg-surface-line font-bold" : "underline underline-offset-4 hover:bg-surface-line"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div
          key={t.key}
          role="tabpanel"
          id={`${uid}-panel-${t.key}`}
          aria-labelledby={`${uid}-tab-${t.key}`}
          hidden={tab !== t.key}
        >
          <CodeEditor
            language={t.key}
            label={`${t.label} のコード`}
            value={files[t.key]}
            onChange={(v) => setFiles((f) => ({ ...f, [t.key]: v }))}
            height="10rem"
          />
        </div>
      ))}
      <div className="flex gap-2 border-t border-line p-3">
        <button
          type="button"
          onClick={run}
          disabled={running}
          className="btn btn-sm btn-primary"
        >
          {running ? "動かしています…" : "動かしてみる"}
        </button>
        <button
          type="button"
          onClick={() => {
            setFiles(initial);
          }}
          className="btn btn-sm btn-secondary"
        >
          元に戻す
        </button>
      </div>
      <div aria-live="polite" className="space-y-2 border-t border-line p-3 text-sm">
        {output === null ? (
          <p className="text-fg-muted">「動かしてみる」を押すと、ここに結果が出ます。</p>
        ) : (
          <>
            {output.timedOut && <p role="alert">{TRY_TEXT.timedOut}</p>}
            {output.errors.map((e, i) => (
              <p key={`e${i}`} role="alert" className="text-ng">
                {runErrorText(e)}
              </p>
            ))}
            {output.logs.length > 0 && (
              <pre className="overflow-auto rounded border border-line bg-surface p-3 leading-relaxed">{output.logs.join("\n")}</pre>
            )}
            {output.logs.length === 0 && output.errors.length === 0 && !output.timedOut && !showPreview && (
              <p className="text-fg-muted">{TRY_TEXT.empty}</p>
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
