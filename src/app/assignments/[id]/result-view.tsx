import { InlineCodeText } from "@/app/_components/inline-code-text";
import type { GradeResult, Judgment } from "@/lib/grading/grade";

export interface ResultViewData {
  score: number;
  maxScore: number;
  status: GradeResult["status"];
  judgments: Judgment[];
}

export function scoreLabel(r: { score: number; maxScore: number; status: GradeResult["status"] }): string {
  return r.status === "partial"
    ? `暫定 ${r.score}/${r.maxScore}点（考察の採点は準備中です）`
    : `${r.score}/${r.maxScore}点`;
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

function JudgmentRow({ judgment: j }: { judgment: Judgment }) {
  switch (j.status) {
    case "ok":
      return (
        <li className="flex gap-3 px-4 py-2">
          <span className="shrink-0 font-bold text-ok">
            <span aria-hidden="true">✓ </span>できています
          </span>
          <span>
            <InlineCodeText text={j.condition} />
          </span>
        </li>
      );
    case "pending":
      return (
        <li className="flex gap-3 px-4 py-2">
          <span className="shrink-0 font-bold text-warn">保留</span>
          <span>
            <InlineCodeText text={j.condition} />
          </span>
        </li>
      );
    case "violated":
      return (
        <li className="space-y-1 bg-ng-soft px-4 py-2">
          <div className="flex gap-3">
            <span className="shrink-0 font-bold text-ng">
              <span aria-hidden="true">✗ </span>できていません
            </span>
            <span>
              <InlineCodeText text={j.condition} />
            </span>
            <span className="ml-auto shrink-0 font-bold text-ng">-{j.deduct}点</span>
          </div>
          <p className="text-sm">
            <InlineCodeText text={j.explain} />
          </p>
          {j.note && <p className="text-sm text-ng">{j.note}</p>}
        </li>
      );
  }
}
