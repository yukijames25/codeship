import type { ReviewResult } from "@/lib/review/result";

export interface CriterionTitle {
  id: string;
  title: string;
}

/**
 * AI レビューの結果。基準ごとに「できている / 直すとよい」・理由・問いを出し、最後に全体のひとこと。
 * サーバーの画面（過去のレビュー）とクライアントのエディタ（今回のレビュー）の両方で使う。
 */
export function ReviewView({ result, criteria }: { result: ReviewResult; criteria: CriterionTitle[] }) {
  const titleOf = new Map(criteria.map((c) => [c.id, c.title]));
  return (
    <div className="space-y-4">
      <ul className="panel divide-y divide-line">
        {result.criteria.map((c) => (
          <li key={c.id} className="space-y-1 break-words px-4 py-3">
            <p className="font-bold">{titleOf.get(c.id) ?? c.id}</p>
            <p className={c.verdict === "ok" ? "font-bold text-ok" : "font-bold text-warn"}>
              {c.verdict === "ok" ? "できている" : "直すとよい"}
            </p>
            <p className="whitespace-pre-wrap">
              <span className="meta mr-2">理由</span>
              {c.reason}
            </p>
            {c.question && c.question.trim() !== "" && (
              <p className="whitespace-pre-wrap">
                <span className="meta mr-2">問い</span>
                {c.question}
              </p>
            )}
          </li>
        ))}
      </ul>
      <div>
        <p className="meta">全体のひとこと</p>
        <p className="whitespace-pre-wrap">{result.summary}</p>
      </div>
    </div>
  );
}
