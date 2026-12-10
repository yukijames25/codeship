"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dateTimeInTokyo } from "@/lib/dates";
import { postReflectionRetry, postSubmission } from "@/lib/submissions/client";
import { hasUnsavedEdits } from "@/lib/pending-saves";
import { markRenderSeen } from "@/lib/render-once";
import { HISTORY_LIMIT, type SubmissionSummary } from "@/lib/submissions/history";
import { retryBlockAfter, type RetryBlock } from "@/lib/submissions/retry-block";
import type { DomProbes } from "@/lib/runner/dom";
import type { RunStep } from "@/lib/runner/steps";
import type { EditorLanguage } from "@/app/_components/code-editor";
import { latestSubmissionId, NextStep, ResultView, RunStepsNotice, scoreLabel } from "./result-view";
import { Workspace, type Files, type SubmissionInput, type SubmitOutcome } from "./workspace";

const RESULT_HEADING_ID = "result-score";

/**
 * 1 列表示（lg 未満）では採点結果が提出履歴の上にあるので、結果まで移る。
 * 2 列表示では結果が横に見えているので、ページを動かさない。
 */
export function revealResultIfStacked(
  el: { scrollIntoView: (arg: ScrollIntoViewOptions) => void } | null,
  matchMedia: (query: string) => { matches: boolean },
) {
  if (matchMedia("(min-width: 1024px)").matches) return;
  el?.scrollIntoView({ block: "start" });
}

/** エディタ・実行・提出と、採点結果・提出履歴（クライアント） */
export function SubmissionArea({
  renderId,
  assignmentId,
  userId,
  reflectionPrompt,
  initialFiles,
  initialReflection,
  initialSavedAt,
  initialTab,
  probes,
  runSteps,
  hasAiCriterion,
  initialHistory,
  historyError,
  next,
}: {
  /** サーバーが描画のたびに作る ID。戻る・進むで古い描画が使い回されたかを見分ける */
  renderId: string;
  assignmentId: string;
  /** ログイン中のユーザー（「実行」の保存したデータを、ユーザーごとに分けて残す） */
  userId: string;
  reflectionPrompt: string;
  initialFiles: Files;
  initialReflection: string;
  initialSavedAt: string | null;
  initialTab: EditorLanguage;
  probes: DomProbes | null;
  /** 提出のときに自動で行う操作（課題の run_steps）。無ければ null */
  runSteps: RunStep[] | null;
  /** 課題に AI が読む基準があるか（提出中の文を決める） */
  hasAiCriterion: boolean;
  initialHistory: SubmissionSummary[];
  historyError: boolean;
  /** 採点結果の下に出す「次へ」のリンク（コースの次の項目。最後の課題ならホーム） */
  next: { href: string; label: string };
}) {
  const [history, setHistory] = useState<SubmissionSummary[]>(initialHistory);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 提出したら、その結果の見出しへ移る
  const [justSubmitted, setJustSubmitted] = useState(0);
  const resultRef = useRef<HTMLElement>(null);
  // 提出履歴を押して選んだ回が変わったことを、スクリーンリーダーに伝える
  const [announcement, setAnnouncement] = useState("");
  // 古い内容を表示しないよう、ページを読みこみ直している
  const [reloading, setReloading] = useState(false);
  const renderChecked = useRef<string | null>(null);
  // 考察の再採点: 押している間・失敗したときの文・成功したら結果を描き直す（状態の時刻も今に戻す）ための番号
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retryRev, setRetryRev] = useState(0);
  // 再採点を断られた提出では、このページでボタンを止める（押しても同じ理由で断られるため）。
  // until を過ぎたら止めるのをやめる。新しい提出・再採点の成功でも消す
  const [retryBlock, setRetryBlock] = useState<({ submissionId: string } & RetryBlock) | null>(null);

  // ブラウザの「戻る・進む」では、Next.js が前に受け取った描画（＝その時点の下書きと提出履歴）を使い回す。
  // そのまま編集すると古い内容から書き直すことになるので、同じ描画を2回目に見たら読みこみ直す。
  useEffect(() => {
    // 同じ描画は1回だけ確かめる（StrictMode の2回実行対策）。サーバーアクションで描画が変わったら、新しい描画も記録する
    if (renderChecked.current === renderId) return;
    renderChecked.current = renderId;
    // 読みこみ直すまでの一瞬に編集されても、古い基準の保存はサーバーが衝突として断る
    if (markRenderSeen(renderId)) window.location.reload();
  }, [renderId]);

  // ブラウザの戻る・進むのキャッシュ（bfcache）から復元されたときも、未保存の変更が無ければ読みこみ直す。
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

  const blockUntil = retryBlock?.until ?? null;
  useEffect(() => {
    if (blockUntil === null) return;
    const id = setTimeout(() => {
      setRetryBlock(null);
      setRetryError(null);
    }, Math.max(0, blockUntil - Date.now()));
    return () => clearTimeout(id);
  }, [blockUntil]);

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
      setRetryError(null);
      setRetryBlock(null);
      setJustSubmitted((n) => n + 1);
      return { ok: true };
    },
    [assignmentId],
  );

  const onRetry = useCallback(async (submissionId: string) => {
    setRetrying(true);
    setRetryError(null);
    const out = await postReflectionRetry(submissionId);
    setRetrying(false);
    if (!out.ok) {
      setRetryError(out.message);
      // server が断った理由が分かるときだけ止める（通信の失敗などでは、もう一度押せるように残す）
      if (out.reason) setRetryBlock({ submissionId, ...retryBlockAfter(out.reason, Date.now()) });
      return;
    }
    setRetryBlock(null);
    const { result } = out;
    setHistory((prev) =>
      prev.map((h) =>
        h.id === submissionId
          ? { ...h, score: result.score, maxScore: result.maxScore, status: result.status, judgments: result.judgments }
          : h,
      ),
    );
    setRetryRev((n) => n + 1);
  }, []);

  const selected = history.find((h) => h.id === selectedId) ?? null;
  // 再採点のボタンは、いちばん新しい提出を表示しているときだけ（古い提出で押しても断られるため）
  const selectedIsLatest = selected !== null && selected.id === latestSubmissionId(history);
  const selectedBlock = selected !== null && retryBlock?.submissionId === selected.id ? retryBlock : null;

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
        userId={userId}
        reflectionPrompt={reflectionPrompt}
        initialFiles={initialFiles}
        initialReflection={initialReflection}
        initialSavedAt={initialSavedAt}
        initialTab={initialTab}
        probes={probes}
        runSteps={runSteps}
        hasAiCriterion={hasAiCriterion}
        onSubmit={onSubmit}
      />

      <div className="grid gap-8 lg:grid-cols-2">
        <section ref={resultRef} aria-labelledby="result-heading" className="min-w-0 scroll-mt-4">
          <h2 id="result-heading" className="section-title">
            採点結果
            {selected && (
              <span className="meta ml-3 font-normal">
                {dateTimeInTokyo(selected.createdAt)} の提出
              </span>
            )}
          </h2>
          {selected ? (
            <div className="space-y-4">
              {runSteps && runSteps.length > 0 && <RunStepsNotice steps={runSteps} />}
              <ResultView
                key={`${selected.id}:${retryRev}`}
                result={selected}
                headingId={RESULT_HEADING_ID}
                onRetry={selectedIsLatest && !selectedBlock ? () => void onRetry(selected.id) : undefined}
                retrying={retrying}
                retryWaiting={selectedBlock?.waiting === true}
              />
              {retryError && selectedIsLatest && (
                <p role="alert" className="text-sm text-ng">
                  {retryError}
                </p>
              )}
              <NextStep judgments={selected.judgments} next={next} />
            </div>
          ) : (
            <p className="meta">
              {history.length > 0
                ? "提出履歴を押すと、その回の採点結果が出ます"
                : "「提出」を押すと、ここに採点結果が出ます"}
            </p>
          )}
        </section>

        <section aria-labelledby="history-heading" className="min-w-0">
          <h2 id="history-heading" className="section-title">
            提出履歴
          </h2>
          {historyError && (
            <p className="mb-2 text-sm text-ng">提出履歴を読めませんでした。ページを読みこみ直してください</p>
          )}
          {history.length === 0 ? (
            !historyError && <p className="meta">まだ提出していません</p>
          ) : (
            <ul className="panel divide-y divide-line">
              {history.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    onClick={() => {
                      // フォーカスは動かさない（キーボードで履歴を順に見比べられるように）
                      setSelectedId(h.id);
                      setRetryError(null);
                      setAnnouncement(`${dateTimeInTokyo(h.createdAt)} の提出の採点結果を表示しました`);
                      revealResultIfStacked(resultRef.current, (q) => window.matchMedia(q));
                    }}
                    aria-pressed={h.id === selectedId}
                    className={`flex w-full gap-4 px-4 py-2 text-left hover:bg-surface-line ${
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
          <p role="status" className="sr-only">{announcement}</p>
        </section>
      </div>
    </>
  );
}
