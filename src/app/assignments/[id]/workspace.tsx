"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { timeInTokyo } from "@/lib/dates";
import { runInIframe } from "@/lib/runner/run-in-iframe";
import { LOOP_LIMIT_ERROR, type RunResult } from "@/lib/runner/srcdoc";
import { useDraftSaver } from "@/lib/draft-saver";
import { saveDraft, type SaveDraftResult } from "./actions";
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
/** 保存に失敗したとき、自動で1回だけ送り直すまでの時間 */
const SAVE_RETRY_MS = 5000;

type Draft = Files & { reflection: string };

/** 提出する内容（実行結果は提出の直前にこの画面で1回動かしたもの） */
export interface SubmissionInput {
  files: Files;
  reflection: string;
  run: RunResult;
}
export type SubmitOutcome = { ok: true } | { ok: false; message: string };

const SUBMIT_FAILED = "提出できませんでした。通信状態を確かめてもう一度試してください";

const TABS: { key: EditorLanguage; label: string }[] = [
  { key: "html", label: "HTML" },
  { key: "css", label: "CSS" },
  { key: "js", label: "JS" },
];

type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; savedAt: string }
  | { kind: "error"; message: string | null };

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
  /** 提出する。失敗したら画面に出すメッセージを返す（エディタの内容は消さない） */
  onSubmit?: (input: SubmissionInput) => Promise<SubmitOutcome>;
}) {
  const [files, setFiles] = useState<Files>(initialFiles);
  const [reflection, setReflection] = useState(initialReflection);
  const [tab, setTab] = useState<EditorLanguage>("html");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(
    initialSavedAt ? { kind: "saved", savedAt: initialSavedAt } : { kind: "idle" },
  );
  const [runState, setRunState] = useState<RunState>({ kind: "idle" });
  // 実行結果の iframe が残っているか（setInterval などが動き続けていることがあるので、停止で消せるようにする）
  const [canStop, setCanStop] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // 保存の呼び出しごとに番号を振り、最後に送った分の結果だけを表示する
  const saveSeq = useRef(0);

  const save = useCallback(
    async (draft: Draft): Promise<boolean> => {
      const seq = ++saveSeq.current;
      setSaveStatus({ kind: "saving" });
      let result: SaveDraftResult;
      try {
        result = await saveDraft(assignmentId, draft);
      } catch {
        result = { ok: false, message: "", showToUser: false };
      }
      if (seq === saveSeq.current) {
        setSaveStatus(
          result.ok
            ? { kind: "saved", savedAt: result.savedAt }
            : { kind: "error", message: result.showToUser ? result.message : null },
        );
      }
      return result.ok;
    },
    [assignmentId],
  );
  // 失敗した内容は未保存のまま残り、次の flush（実行・提出・画面を離れるとき）や自動の再送で送り直す
  const saver = useDraftSaver(save, SAVE_DELAY_MS, SAVE_RETRY_MS);

  // 保存に送る最新の内容（state の更新を待たずに読めるように ref にも持つ）
  const latest = useRef<Draft>({ ...initialFiles, reflection: initialReflection });

  const changeFile = useCallback(
    (key: EditorLanguage, value: string) => {
      setFiles((prev) => ({ ...prev, [key]: value }));
      latest.current = { ...latest.current, [key]: value };
      saver.change(latest.current);
    },
    [saver],
  );
  const changeHtml = useCallback((v: string) => changeFile("html", v), [changeFile]);
  const changeCss = useCallback((v: string) => changeFile("css", v), [changeFile]);
  const changeJs = useCallback((v: string) => changeFile("js", v), [changeFile]);
  const onChangeByKey: Record<EditorLanguage, (v: string) => void> = { html: changeHtml, css: changeCss, js: changeJs };

  const changeReflection = useCallback(
    (value: string) => {
      setReflection(() => value);
      latest.current = { ...latest.current, reflection: value };
      saver.change(latest.current);
    },
    [saver],
  );

  // ページを離れる前に、まだ送っていない変更を送ってみる（届くとは限らない）
  useEffect(() => {
    const onBeforeUnload = () => {
      if (saver.isDirty()) saver.flush();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saver]);

  // 実行
  const previewRef = useRef<HTMLDivElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const runSeq = useRef(0);

  /** 実行して結果を表示する。別の実行や停止で置き換わったら null */
  async function execute(): Promise<RunResult | null> {
    const container = previewRef.current;
    if (!container) return null;
    const seq = ++runSeq.current;
    const { html, css, js } = latest.current;
    const { result, stop } = runInIframe(container, { html, css, js });
    stopRef.current = stop;
    setCanStop(true);
    setRunState({ kind: "running" });
    const r = await result;
    // 新しい実行や停止ボタンで置き換わっていたら、古い結果は表示しない
    if (seq !== runSeq.current) return null;
    if (r.timedOut) {
      // 時間切れのときは runInIframe が iframe を消している
      stopRef.current = null;
      setCanStop(false);
    }
    setRunState({ kind: "done", result: r });
    return r;
  }

  async function run() {
    saver.flush();
    await execute();
  }

  function stop() {
    const s = stopRef.current;
    if (!s) return;
    stopRef.current = null;
    setCanStop(false);
    if (runState.kind === "running") {
      runSeq.current++;
      setRunState({ kind: "stopped" });
    }
    // 実行が終わったあとなら、出力はそのまま残して iframe だけを消す
    s();
  }

  // 画面を離れたら実行中のコードを止める
  useEffect(() => () => stopRef.current?.(), []);

  async function submit() {
    if (!onSubmit || submitting) return;
    saver.flush();
    setSubmitting(true);
    setSubmitError(null);
    try {
      // 提出する内容で1回実行し、その結果を一緒に送る
      const { html, css, js, reflection: r } = latest.current;
      const runResult = await execute();
      if (!runResult) {
        setSubmitError(SUBMIT_FAILED);
        return;
      }
      const outcome = await onSubmit({ files: { html, css, js }, reflection: r, run: runResult });
      if (!outcome.ok) setSubmitError(outcome.message);
    } catch {
      setSubmitError(SUBMIT_FAILED);
    } finally {
      setSubmitting(false);
    }
  }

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
                onChange={onChangeByKey[t.key]}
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
              disabled={submitting}
              className="rounded bg-blue-700 px-4 py-1 font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              実行
            </button>
            <button
              type="button"
              onClick={stop}
              disabled={!canStop || submitting}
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
            role="log"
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
          className="rounded bg-green-700 px-6 py-2 font-bold text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? "提出しています…" : "提出"}
        </button>
        <p role="alert" className="text-sm text-red-700">
          {submitError && (
            <>
              {submitError}
              <span className="block text-gray-700">書いた内容はこの画面に残っています</span>
            </>
          )}
        </p>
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
          {status.message && <span className="block">{status.message}</span>}
        </span>
      );
  }
}
