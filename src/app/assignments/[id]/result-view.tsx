import Link from "next/link";
import { InlineCodeText } from "@/app/_components/inline-code-text";
import type { GradeResult, Judgment } from "@/lib/grading/grade";
import type { RunStep } from "@/lib/runner/steps";
import {
  FIX_AND_RESUBMIT,
  JUDGMENT_LABEL,
  judgmentText,
  MENTOR_JUDGED_LABEL,
  RUN_STEPS_NOTICE,
  runStepsText,
  scoreLabel,
} from "@/lib/screen-text";

export { scoreLabel };

export interface ResultViewData {
  score: number;
  maxScore: number;
  status: GradeResult["status"];
  judgments: Judgment[];
}

/** 採点結果。保存された判定（judgments）だけから表示する */
export function ResultView({ result, headingId }: { result: ResultViewData; headingId?: string }) {
  return (
    <div className="space-y-3">
      <h3
        id={headingId}
        tabIndex={-1}
        className={`text-lg font-bold focus:outline-none ${result.status === "partial" ? "text-warn" : ""}`}
      >
        {scoreLabel(result)}
      </h3>
      <ul className="panel divide-y divide-line">
        {result.judgments.map((j) => (
          <JudgmentRow key={j.criterionId} judgment={j} />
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

function JudgmentRow({ judgment: j }: { judgment: Judgment }) {
  switch (j.status) {
    case "ok":
      return (
        <li className="flex gap-3 px-4 py-2">
          <span className="shrink-0 font-bold text-ok">
            <span aria-hidden="true">{`${OK_MARK} `}</span>{OK_TEXT}
          </span>
          <span>
            <InlineCodeText text={judgmentText(j)} />
            <MentorJudged judgment={j} />
          </span>
        </li>
      );
    case "pending":
      return (
        <li className="flex gap-3 px-4 py-2">
          <span className="shrink-0 font-bold text-warn">{JUDGMENT_LABEL.pending}</span>
          <span>
            <InlineCodeText text={judgmentText(j)} />
          </span>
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
          {j.note && <p className="text-sm text-ng">{j.note}</p>}
          <MentorJudged judgment={j} />
        </li>
      );
  }
}
