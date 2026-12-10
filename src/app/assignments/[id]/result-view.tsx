"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { InlineCodeText } from "@/app/_components/inline-code-text";
import type { GradeResult, Judgment } from "@/lib/grading/grade";
import { findReflectionJudgment, reflectionAiState, type ReflectionAiState } from "@/lib/grading/reflection-state";
import type { RunStep } from "@/lib/runner/steps";
import {
  AI_JUDGED_LABEL,
  AI_VIOLATED_HINT,
  FIX_AND_RESUBMIT,
  JUDGMENT_LABEL,
  judgmentText,
  MENTOR_JUDGED_LABEL,
  REFLECTION_GRADING,
  REFLECTION_RETRY_BUTTON,
  RUN_STEPS_NOTICE,
  runStepsText,
  scoreLabel,
} from "@/lib/screen-text";
import { useHydrated } from "@/lib/use-hydrated";

export { scoreLabel };

export interface ResultViewData {
  score: number;
  maxScore: number;
  status: GradeResult["status"];
  judgments: Judgment[];
  /** 提出の時刻。考察の AI の状態（再採点できる期間）を決めるのに使う */
  createdAt?: string;
}

/**
 * 履歴のうち、いちばん新しい提出の id（createdAt が最も新しいもの。同じなら id が大きいもの）。
 * 再採点のボタンは、この提出を表示しているときだけ出す（古い提出で押しても断られるため）
 */
export function latestSubmissionId(history: { id: string; createdAt: string }[]): string | null {
  let best: { id: string; createdAt: string; ms: number } | null = null;
  for (const h of history) {
    const ms = Date.parse(h.createdAt);
    if (!best || ms > best.ms || (ms === best.ms && h.id > best.id)) best = { ...h, ms };
  }
  return best?.id ?? null;
}

/**
 * 状態が時間で変わる時刻（ms）。minute はボタンが出る時刻（retryAt ちょうどで押せる）、
 * running は古くなる時刻（retryAt ちょうどはまだ running なので、その 1 ms あと）。無ければ null
 */
function refreshAtMs(ai: ReflectionAiState | undefined): number | null {
  if (!ai?.retryAt) return null;
  const ms = Date.parse(ai.retryAt);
  if (Number.isNaN(ms)) return null;
  if (ai.kind === "running") return ms + 1;
  if (ai.kind === "minute" && !ai.canRetry) return ms;
  return null;
}

/**
 * 採点結果。保存された判定（judgments）だけから表示する。
 * 学習者の画面では、考察の AI の状態（設計書 §7.2）の文を出し、onRetry があって押せるときだけ再採点のボタンを出す。
 * メンターの画面（viewer="mentor"）では、学習者向けの文（押してください・メンターに伝えてください）は出さない
 */
export function ResultView({
  result,
  headingId,
  onRetry,
  retrying = false,
  retryWaiting = false,
  now: initialNow,
  viewer = "learner",
}: {
  result: ResultViewData;
  headingId?: string;
  onRetry?: () => void;
  retrying?: boolean;
  /** 再採点を「いま採点しています」と断られたあと。ボタンの場所に「採点しています…」を出す */
  retryWaiting?: boolean;
  /** 状態を決める初めの時刻（テスト用）。無ければ今（hydrate のあとに決める） */
  now?: Date;
  viewer?: "learner" | "mentor";
}) {
  const [now, setNow] = useState<Date>(() => initialNow ?? new Date());
  // server と browser の時刻がちがうと、70 秒・60 秒の境目で描画がずれる（hydration のずれ）。
  // now が渡されていなければ、hydrate が終わるまでは状態を決めない（メンターが読む文・ボタンなし）
  const hydrated = useHydrated();
  const learner = viewer === "learner";
  const reflection = findReflectionJudgment(result.judgments);
  const ai =
    learner && result.createdAt && (initialNow !== undefined || hydrated)
      ? reflectionAiState(reflection, now, result.createdAt)
      : undefined;
  const canRetry = onRetry !== undefined && ai?.canRetry === true;
  const refreshAt = learner ? refreshAtMs(ai) : null;

  // 状態が時間で変わる時刻（minute のボタンが出る・running が古くなる）に描き直す
  useEffect(() => {
    if (refreshAt === null) return;
    const id = setTimeout(() => setNow(new Date()), Math.max(0, refreshAt - Date.now()));
    return () => clearTimeout(id);
  }, [refreshAt, now]);

  // ボタンを出さない提出（古い履歴）では、押すことを求める文を出さない
  const labelAi = ai && onRetry === undefined && (ai.kind === "minute" || ai.kind === "retry") ? undefined : ai;

  let retryArea: ReactNode = null;
  if (learner && retryWaiting) {
    retryArea = <p role="status">{REFLECTION_GRADING}</p>;
  } else if (canRetry || (onRetry !== undefined && retrying)) {
    retryArea = (
      <button type="button" className="btn btn-secondary" onClick={onRetry} disabled={retrying}>
        {retrying ? REFLECTION_GRADING : REFLECTION_RETRY_BUTTON}
      </button>
    );
  }

  return (
    <div className="space-y-3">
      <h3
        id={headingId}
        tabIndex={-1}
        className={`text-lg font-bold focus:outline-none ${result.status === "partial" ? "text-warn" : ""}`}
      >
        {scoreLabel(result, labelAi)}
      </h3>
      <ul className="panel divide-y divide-line">
        {result.judgments.map((j) => (
          <JudgmentRow
            key={j.criterionId}
            judgment={j}
            viewer={viewer}
            below={j === reflection && j.status === "pending" ? retryArea : null}
          />
        ))}
      </ul>
    </div>
  );
}

/**
 * 採点結果の下に出す次の一歩。✗ の行があれば直して出し直せることを伝え、「次へ」は控えめなリンクにする。
 * ✗ が無ければ（保留の「暫定」も含む）「次へ」を主なリンクにする（AI の採点待ちで先に進むのを止めない）
 */
export function NextStep({
  judgments,
  next,
}: {
  judgments: Judgment[];
  next: { href: string; label: string };
}) {
  if (judgments.some((j) => j.status === "violated")) {
    return (
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <p className="font-bold">{FIX_AND_RESUBMIT}</p>
        <Link href={next.href} className="text-link underline underline-offset-4">
          {next.label}
        </Link>
      </div>
    );
  }
  return (
    <p>
      <Link href={next.href} className="btn btn-primary">
        {next.label}
      </Link>
    </p>
  );
}

/** 課題に台本（run_steps）があるとき、採点結果の上に出す説明（提出のときに自動で行った操作） */
export function RunStepsNotice({ steps }: { steps: RunStep[] }) {
  return (
    <div className="panel px-4 py-3 text-sm">
      <p className="font-bold">{RUN_STEPS_NOTICE}</p>
      <ol className="mt-1 list-decimal pl-6">
        {runStepsText(steps).map((line, i) => (
          <li key={i}>
            <InlineCodeText text={line} />
          </li>
        ))}
      </ol>
    </div>
  );
}

// "✓ できています" を最初の空白で、アイコン（aria-hidden）と本文に分ける
const [OK_MARK, OK_TEXT] = splitLabel(JUDGMENT_LABEL.ok);
const [NG_MARK, NG_TEXT] = splitLabel(JUDGMENT_LABEL.violated);

function splitLabel(label: string): [string, string] {
  const i = label.indexOf(" ");
  return [label.slice(0, i), label.slice(i + 1)];
}

/** AI が判定した行の印と、AI のひとこと（✗ の学習者の画面では、メンターに伝えられることも） */
function AiJudged({ judgment: j, viewer }: { judgment: Judgment; viewer: "learner" | "mentor" }) {
  if (j.by !== "ai") return null;
  return (
    <>
      <span className="block text-sm">
        <span className="font-bold">{AI_JUDGED_LABEL}</span>
        {j.note && <span className="whitespace-pre-wrap break-words">{`: ${j.note}`}</span>}
      </span>
      {j.status === "violated" && viewer === "learner" && <span className="block text-sm">{AI_VIOLATED_HINT}</span>}
    </>
  );
}

/** メンターが判定した行の印と、メンターのひとこと */
function MentorJudged({ judgment: j }: { judgment: Judgment }) {
  if (j.by !== "mentor") return null;
  return (
    <span className="block text-sm">
      <span className="font-bold">{MENTOR_JUDGED_LABEL}</span>
      {j.mentorNote && <span className="whitespace-pre-wrap break-words">{`: ${j.mentorNote}`}</span>}
    </span>
  );
}

function JudgmentRow({
  judgment: j,
  viewer,
  below,
}: {
  judgment: Judgment;
  viewer: "learner" | "mentor";
  /** 行の下に出すもの（考察の保留の行の再採点のボタン） */
  below: ReactNode;
}) {
  switch (j.status) {
    case "ok":
      return (
        <li className="flex gap-3 px-4 py-2">
          <span className="shrink-0 font-bold text-ok">
            <span aria-hidden="true">{`${OK_MARK} `}</span>{OK_TEXT}
          </span>
          <span>
            <InlineCodeText text={judgmentText(j)} />
            <AiJudged judgment={j} viewer={viewer} />
            <MentorJudged judgment={j} />
          </span>
        </li>
      );
    case "pending":
      return (
        <li className="space-y-2 px-4 py-2">
          <div className="flex gap-3">
            <span className="shrink-0 font-bold text-warn">{JUDGMENT_LABEL.pending}</span>
            <span>
              <InlineCodeText text={judgmentText(j)} />
            </span>
          </div>
          {below && <div>{below}</div>}
        </li>
      );
    case "violated":
      return (
        <li className="space-y-1 bg-ng-soft px-4 py-2">
          <div className="flex gap-3">
            <span className="shrink-0 font-bold text-ng">
              <span aria-hidden="true">{`${NG_MARK} `}</span>{NG_TEXT}
            </span>
            <span>
              <InlineCodeText text={judgmentText(j)} />
            </span>
            <span className="ml-auto shrink-0 font-bold text-ng">-{j.deduct}点</span>
          </div>
          <p className="text-sm">
            <InlineCodeText text={j.explain} />
          </p>
          {j.by === "ai" ? (
            <p className="text-sm text-ng">
              <AiJudged judgment={j} viewer={viewer} />
            </p>
          ) : (
            j.note && <p className="text-sm text-ng">{j.note}</p>
          )}
          <MentorJudged judgment={j} />
        </li>
      );
  }
}
