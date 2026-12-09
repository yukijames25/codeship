import { getPhase } from "@/lib/content/phase";
import { dateTimeInTokyo } from "@/lib/dates";
import type { PhaseStatus, ReviewRow } from "@/lib/development";

function ReviewView({ review, phase }: { review: ReviewRow; phase: PhaseStatus["phase"] }) {
  if (review.status !== "ok" || !review.result) {
    return <p className="text-warn">AI のレビューを受けられなかった（unavailable）</p>;
  }
  const titles = new Map(getPhase(phase).criteria.map((c) => [c.id, c.title]));
  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {review.result.criteria.map((c) => (
          <li key={c.id}>
            <p className="font-bold break-words">
              {titles.get(c.id) ?? c.id}
              {" ・ "}
              <span className={c.verdict === "ok" ? "text-ok" : "text-warn"}>
                {c.verdict === "ok" ? "よい" : "もう少し"}
              </span>
            </p>
            <p className="whitespace-pre-wrap break-words">{c.reason}</p>
            {c.question && (
              <p className="whitespace-pre-wrap break-words">
                <span className="meta">問い: </span>
                {c.question}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="whitespace-pre-wrap break-words">{review.result.summary}</p>
    </div>
  );
}

/** 開発期の成果物（フェーズごとの最新版）と最新の AI レビューを、メンターが読む。本文は文字のまま出す */
export function DevelopmentSection({ statuses }: { statuses: PhaseStatus[] }) {
  return (
    <div className="space-y-4">
      {statuses.map((s) => (
        <section key={s.phase} aria-labelledby={`dev-${s.phase}`} className="panel space-y-3 px-4 py-3">
          <h3 id={`dev-${s.phase}`} className="font-bold break-words">
            {getPhase(s.phase).title}
            <span className="meta">{` ・ ${s.versions}版`}</span>
          </h3>
          {s.latest === null ? (
            <p className="text-fg-muted">まだ書いていません</p>
          ) : (
            <>
              <p className="meta">
                最新版:{" "}
                <time dateTime={s.latest.created_at}>{dateTimeInTokyo(s.latest.created_at)}</time>
              </p>
              <pre className="whitespace-pre-wrap break-words rounded border border-line bg-surface-raised p-3 text-sm">
                {s.latest.body}
              </pre>
              <div>
                <h4 className="meta">最新の AI レビュー</h4>
                {s.latestReview ? (
                  <ReviewView review={s.latestReview} phase={s.phase} />
                ) : (
                  <p className="text-fg-muted">まだレビューを受けていません</p>
                )}
              </div>
            </>
          )}
        </section>
      ))}
    </div>
  );
}
