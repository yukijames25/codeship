"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { timeInTokyo } from "@/lib/dates";
import { runInIframe } from "@/lib/runner/run-in-iframe";
import { LOOP_LIMIT_ERROR, type RunResult } from "@/lib/runner/srcdoc";
import { useDebouncedCallback } from "@/lib/use-debounced-callback";
import { saveDraft } from "./actions";
import type { EditorLanguage } from "./code-editor";

// CodeMirror はブラウザだけで動かす
const CodeEditor = dynamic(() => import("./code-editor"), {
  ssr: false,
  loading: () => (
    <div className="flex h-96 items-center justify-center text-sm text-gray-600">エディタを読み込んでいます…</div>
  ),
});

export interface Files {
  html: string;
  css: string;
  js: string;
}

const SAVE_DELAY_MS = 1500;
/** 学習者に理由まで見せる保存エラー（文字数オーバー・ログイン切れ） */
const SHOWN_SAVE_MESSAGES = /^(文字数|ログイン)/;

const TABS: { key: EditorLanguage; label: string }[] = [
  { key: "html", label: "HTML" },
  { key: "css", label: "CSS" },
  { key: "js", label: "JS" },
];

type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; savedAt: string }
  | { kind: "error"; message: string };

type RunState =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "stopped" }
  | { kind: "done"; result: RunResult };

function errorText(error: string): string {
  return error === LOOP_LIMIT_ERROR ? "ループが長すぎたので止めました（無限ループになっていませんか？）" : error;
}

export function Workspace({
  assignmentId,
  reflectionPrompt,
  initialFiles,
  initialReflection,
  initialSavedAt,
  onSubmit,
}: {
  assignmentId: string;
  reflectionPrompt: string;
  initialFiles: Files;
  initialReflection: string;
  initialSavedAt: string | null;
  onSubmit?: (files: Files, reflection: string) => Promise<void>;
}) {
  const [files, setFiles] = useState<Files>(initialFiles);
  const [reflection, setReflection] = useState(initialReflection);
  const [tab, setTab] = useState<EditorLanguage>("html");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(
    initialSavedAt ? { kind: "saved", savedAt: initialSavedAt } : { kind: "idle" },
  );
  const [runState, setRunState] = useState<RunState>({ kind: "idle" });
  const [submitting, setSubmitting] = useState(false);

  // 保存の呼び出しごとに番号を振り、最後に送った分の結果だけを表示する
  const saveSeq = useRef(0);
  const dirty = useRef(false);

  const save = useCallback(
    async (draft: Files & { reflection: string }) => {
      const seq = ++saveSeq.current;
      dirty.current = false;
      setSaveStatus({ kind: "saving" });
      let result: Awaited<ReturnType<typeof saveDraft>>;
      try {
        result = await saveDraft(assignmentId, draft);
      } catch {
        result = { ok: false, message: "" };
      }
      if (seq !== saveSeq.current) return;
      setSaveStatus(result.ok ? { kind: "saved", savedAt: result.savedAt } : { kind: "error", message: result.message });
    },
    [assignmentId],
  );
  const debouncer = useDebouncedCallback(save, SAVE_DELAY_MS);

  function edit(nextFiles: Files, nextReflection: string) {
    dirty.current = true;
    debouncer.call({ ...nextFiles, reflection: nextReflection });
  }

  function changeFile(key: EditorLanguage, value: string) {
    const next = { ...files, [key]: value };
    setFiles(next);
    edit(next, reflection);
  }

  function changeReflection(value: string) {
    setReflection(value);
    edit(files, value);
  }

  // ページを離れる前に、まだ送っていない変更を送ってみる（届くとは限らない）
  useEffect(() => {
    const onBeforeUnload = () => {
      if (dirty.current) debouncer.flush();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [debouncer]);

  // 実行
  const previewRef = useRef<HTMLDivElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const runSeq = useRef(0);

  async function run() {
    const container = previewRef.current;
    if (!container) return;
    debouncer.flush();
    const seq = ++runSeq.current;
    const { result, stop } = runInIframe(container, files);
    stopRef.current = stop;
    setRunState({ kind: "running" });
    const r = await result;
    // 新しい実行や停止ボタンで置き換わっていたら、古い結果は表示しない
    if (seq !== runSeq.current) return;
    stopRef.current = null;
    setRunState({ kind: "done", result: r });
  }

  function stop() {
    const s = stopRef.current;
    if (!s) return;
    runSeq.current++;
    stopRef.current = null;
    s();
    setRunState({ kind: "stopped" });
  }

  // 画面を離れたら実行中のコードを止める
  useEffect(() => () => stopRef.current?.(), []);

  async function submit() {
    if (!onSubmit) return;
    debouncer.flush();
    setSubmitting(true);
    try {
      await onSubmit(files, reflection);
    } finally {
      setSubmitting(false);
    }
  }

  const running = runState.kind === "running";

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* エディタ */}
        <section aria-labelledby="editor-heading" className="min-w-0">
          <h2 id="editor-heading" className="mb-2 text-lg font-bold">
            コード
          </h2>
          <div role="tablist" aria-label="ファイル" className="flex gap-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                id={`tab-${t.key}`}
                aria-selected={tab === t.key}
                aria-controls={`panel-${t.key}`}
                onClick={() => setTab(t.key)}
                className={`rounded-t border border-b-0 px-4 py-1 text-sm font-bold ${
                  tab === t.key ? "border-gray-400 bg-white" : "border-transparent bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {TABS.map((t) => (
            <div
              key={t.key}
              role="tabpanel"
              id={`panel-${t.key}`}
              aria-labelledby={`tab-${t.key}`}
              hidden={tab !== t.key}
              className="rounded-b rounded-tr border border-gray-400 bg-white"
            >
              <CodeEditor
                language={t.key}
                label={`${t.label} のコード`}
                value={files[t.key]}
                onChange={(v) => changeFile(t.key, v)}
              />
            </div>
          ))}
        </section>

        {/* 実行 */}
        <section aria-labelledby="run-heading" className="min-w-0">
          <div className="mb-2 flex items-center gap-2">
            <h2 id="run-heading" className="mr-auto text-lg font-bold">
              実行結果
            </h2>
            <button
              type="button"
              onClick={run}
              className="rounded bg-blue-700 px-4 py-1 font-bold text-white hover:bg-blue-800"
            >
              実行
            </button>
            <button
              type="button"
              onClick={stop}
              disabled={!running}
              className="rounded border border-gray-400 px-4 py-1 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              停止
            </button>
          </div>
          <div
            ref={previewRef}
            role="region"
            aria-label="実行結果"
            className="h-64 overflow-hidden rounded border border-gray-400 bg-white [&>iframe]:h-full [&>iframe]:w-full"
          />

          <h3 id="output-heading" className="mt-4 mb-2 font-bold">
            出力
          </h3>
          <div
            aria-labelledby="output-heading"
            aria-live="polite"
            className="min-h-24 overflow-auto rounded border border-gray-400 bg-gray-50 p-2 font-mono text-sm whitespace-pre-wrap break-words"
          >
            <RunOutput state={runState} />
          </div>
        </section>
      </div>

      {/* 考察 */}
      <section aria-labelledby="reflection-heading">
        <h2 id="reflection-heading" className="mb-2 text-lg font-bold">
          <label htmlFor="reflection">考察：{reflectionPrompt}</label>
        </h2>
        <textarea
          id="reflection"
          value={reflection}
          onChange={(e) => changeReflection(e.target.value)}
          rows={6}
          className="w-full rounded border border-gray-400 p-2"
        />
      </section>

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={submit}
          disabled={!onSubmit || submitting}
          aria-describedby={onSubmit ? undefined : "submit-note"}
          className="rounded bg-green-700 px-6 py-2 font-bold text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          提出
        </button>
        {!onSubmit && (
          <p id="submit-note" className="text-sm text-gray-700">
            提出はまもなく使えるようになります
          </p>
        )}
        <p aria-live="polite" className="ml-auto text-sm">
          <SaveStatusText status={saveStatus} />
        </p>
      </div>
    </div>
  );
}

function RunOutput({ state }: { state: RunState }) {
  switch (state.kind) {
    case "idle":
      return <span className="text-gray-600">［実行］を押すと、console.log の出力がここに出ます</span>;
    case "running":
      return <span className="text-gray-600">実行しています…</span>;
    case "stopped":
      return <span className="text-gray-600">実行を止めました</span>;
    case "done": {
      const { logs, errors, timedOut } = state.result;
      if (timedOut) return <span className="text-red-700">実行に時間がかかりすぎたので止めました</span>;
      if (logs.length === 0 && errors.length === 0) {
        return <span className="text-gray-600">（出力はありません）</span>;
      }
      return (
        <>
          {logs.map((line, i) => (
            <div key={`log-${i}`}>{line === "" ? "\u00a0" : line}</div>
          ))}
          {errors.map((e, i) => (
            <div key={`err-${i}`} className="text-red-700">
              {errorText(e)}
            </div>
          ))}
        </>
      );
    }
  }
}

function SaveStatusText({ status }: { status: SaveStatus }) {
  switch (status.kind) {
    case "idle":
      return <span className="text-gray-600">書いた内容は自動で保存されます</span>;
    case "saving":
      return <span className="text-gray-600">保存しています…</span>;
    case "saved":
      return <span className="text-gray-700">保存しました {timeInTokyo(status.savedAt)}</span>;
    case "error":
      return (
        <span className="text-red-700">
          保存に失敗しました（書いた内容はこの画面に残っています）
          {SHOWN_SAVE_MESSAGES.test(status.message) && <span className="block">{status.message}</span>}
        </span>
      );
  }
}
