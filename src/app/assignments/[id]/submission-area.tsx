"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dateTimeInTokyo } from "@/lib/dates";
import { postSubmission } from "@/lib/submissions/client";
import { hasUnsavedEdits } from "@/lib/pending-saves";
import { markRenderSeen } from "@/lib/render-once";
import { HISTORY_LIMIT, type SubmissionSummary } from "@/lib/submissions/history";
import type { EditorLanguage } from "@/app/_components/code-editor";
import { ResultView, scoreLabel } from "./result-view";
import { Workspace, type Files, type SubmissionInput, type SubmitOutcome } from "./workspace";

const RESULT_HEADING_ID = "result-score";

/** エディタ・実行・提出と、採点結果・提出履歴（クライアント） */
export function SubmissionArea({
  renderId,
  assignmentId,
  reflectionPrompt,
  initialFiles,
  initialReflection,
  initialSavedAt,
  initialTab,
  initialHistory,
  historyError,
}: {
  /** サーバーが描画のたびに作る ID。戻る・進むで古い描画が使い回されたかを見分ける */
  renderId: string;
  assignmentId: string;
  reflectionPrompt: string;
  initialFiles: Files;
  initialReflection: string;
  initialSavedAt: string | null;
  initialTab: EditorLanguage;
  initialHistory: SubmissionSummary[];
  historyError: boolean;
}) {
  const [history, setHistory] = useState<SubmissionSummary[]>(initialHistory);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 提出したら、その結果の見出しへ移る
  const [justSubmitted, setJustSubmitted] = useState(0);
  const resultRef = useRef<HTMLElement>(null);
  // 古い内容を表示しないよう、ページを読み込み直している
  const [reloading, setReloading] = useState(false);
  const renderChecked = useRef<string | null>(null);

  // ブラウザの「戻る・進む」では、Next.js が前に受け取った描画（＝その時点の下書きと提出履歴）を使い回す。
  // そのまま編集すると古い内容から書き直すことになるので、同じ描画を2回目に見たら読み込み直す。
  useEffect(() => {
    // 同じ描画は1回だけ確かめる（StrictMode の2回実行対策）。サーバーアクションで描画が変わったら、新しい描画も記録する
    if (renderChecked.current === renderId) return;
    renderChecked.current = renderId;
    // 読み込み直すまでの一瞬に編集されても、古い基準の保存はサーバーが衝突として断る
    if (markRenderSeen(renderId)) window.location.reload();
  }, [renderId]);

  // ブラウザの戻る・進むのキャッシュ（bfcache）から復元されたときも、未保存の変更が無ければ読み込み直す。
  // 未保存の変更があるときは消さない（別の画面で新しく保存されていれば、保存のときに衝突として分かる）
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted || hasUnsavedEdits()) return;
      setReloading(true);
      window.location.reload();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  useEffect(() => {
    if (justSubmitted === 0) return;
    resultRef.current?.scrollIntoView({ block: "start" });
    document.getElementById(RESULT_HEADING_ID)?.focus({ preventScroll: true });
  }, [justSubmitted]);

  const onSubmit = useCallback(
    async ({ files, reflection, run }: SubmissionInput): Promise<SubmitOutcome> => {
      const out = await postSubmission({ assignmentId, ...files, reflection, run });
      if (!out.ok) return out;
      const { id, createdAt, result } = out.submission;
      const item: SubmissionSummary = {
        id,
        createdAt,
        score: result.score,
        maxScore: result.maxScore,
        status: result.status,
        judgments: result.judgments,
      };
      setHistory((prev) => [item, ...prev.filter((h) => h.id !== id)].slice(0, HISTORY_LIMIT));
      setSelectedId(id);
      setJustSubmitted((n) => n + 1);
      return { ok: true };
    },
    [assignmentId],
  );

  const selected = history.find((h) => h.id === selectedId) ?? null;

  if (reloading) {
    return (
      <p role="status" className="text-fg-muted">
        最新の内容を読み込んでいます…
      </p>
    );
  }

  return (
    <>
      <Workspace
        assignmentId={assignmentId}
        reflectionPrompt={reflectionPrompt}
        initialFiles={initialFiles}
        initialReflection={initialReflection}
        initialSavedAt={initialSavedAt}
        initialTab={initialTab}
        onSubmit={onSubmit}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section ref={resultRef} aria-labelledby="result-heading" className="min-w-0 scroll-mt-4">
          <h2 id="result-heading" className="mb-2 text-lg font-bold">
            採点結果
            {selected && (
              <span className="ml-2 text-sm font-normal text-fg-muted">
                {dateTimeInTokyo(selected.createdAt)} の提出
              </span>
            )}
          </h2>
          {selected ? (
            <ResultView result={selected} headingId={RESULT_HEADING_ID} />
          ) : (
            <p className="text-sm text-fg-muted">
              {history.length > 0
                ? "提出履歴を押すと、その回の採点結果が出ます"
                : "［提出］を押すと、ここに採点結果が出ます"}
            </p>
          )}
        </section>

        <section aria-labelledby="history-heading" className="min-w-0">
          <h2 id="history-heading" className="mb-2 text-lg font-bold">
            提出履歴
          </h2>
          {historyError && (
            <p className="mb-2 text-sm text-ng">提出履歴を読めませんでした。ページを読み込み直してください</p>
          )}
          {history.length === 0 ? (
            !historyError && <p className="text-sm text-fg-muted">まだ提出していません</p>
          ) : (
            <ul className="divide-y divide-line rounded border border-line bg-surface-raised">
              {history.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(h.id)}
                    aria-pressed={h.id === selectedId}
                    className={`flex w-full gap-4 px-3 py-2 text-left hover:bg-surface-line ${
                      h.id === selectedId ? "bg-surface-line font-bold" : ""
                    }`}
                  >
                    <span className="shrink-0">{dateTimeInTokyo(h.createdAt)}</span>
                    <span>{scoreLabel(h)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
