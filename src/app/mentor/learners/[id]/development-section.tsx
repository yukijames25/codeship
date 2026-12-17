import { getPhase } from "@/lib/content/phase";
import { dateTimeInTokyo } from "@/lib/dates";
import type { ArtifactRow, PhaseStatus, ReviewRow } from "@/lib/development";

/** レビューのあとに直して、最新版がまだレビュー前のときの見出しの印 */
export const MENTOR_CHANGED_LABEL = "レビュー後に直した";
/** 同じとき、「最新の AI レビュー」の欄に出す文（前のレビューを最新版のものと読み違えないため） */
export const MENTOR_CHANGED_NOTE =
  "レビューのあとに直した版で、まだレビューを受けていません。直す前の版へのレビューは「前の版」にあります";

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

/** 前の版（新しい順）と、それぞれの版へのレビュー。閉じておく */
function OlderVersions({ older, reviews, phase }: { older: ArtifactRow[]; reviews: ReviewRow[]; phase: PhaseStatus["phase"] }) {
  if (older.length === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer meta">{`前の版（${older.length}）`}</summary>
      <ul className="mt-2 space-y-4">
        {older.map((a) => {
          const mine = reviews.filter((r) => r.artifact_id === a.id);
          return (
            <li key={a.id} className="space-y-2 border-t border-line pt-3">
              <p className="meta">
                <time dateTime={a.created_at}>{dateTimeInTokyo(a.created_at)}</time>
              </p>
              <pre className="whitespace-pre-wrap break-words rounded border border-line bg-surface-raised p-3 text-sm">
                {a.body}
              </pre>
              {mine.length > 0 && (
                <div className="space-y-2">
                  <h4 className="meta">この版への AI レビュー</h4>
                  {mine.map((r) => (
                    <ReviewView key={r.id} review={r} phase={phase} />
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

const newestFirst = <T extends { created_at: string }>(rows: T[]): T[] =>
  [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

/**
 * 開発期の成果物（フェーズごとの最新版）と最新の AI レビューを、メンターが読む。本文は文字のまま出す。
 * artifacts / reviews を渡すと、前の版とその版へのレビューも閉じた形で出す（レビューを受けてどう直したかを追える）。
 */
export function DevelopmentSection({
  statuses,
  artifacts = [],
  reviews = [],
}: {
  statuses: PhaseStatus[];
  artifacts?: ArtifactRow[];
  reviews?: ReviewRow[];
}) {
  return (
    <div className="space-y-4">
      {statuses.map((s) => (
        <section key={s.phase} aria-labelledby={`dev-${s.phase}`} className="panel space-y-3 px-4 py-3">
          <h3 id={`dev-${s.phase}`} className="font-bold break-words">
            {getPhase(s.phase).title}
            <span className="meta">{` ・ ${s.versions}版`}</span>
            {s.changedSinceReview && <span className="meta text-warn">{` ・ ${MENTOR_CHANGED_LABEL}`}</span>}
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
                {s.changedSinceReview ? (
                  <p className="text-warn">{MENTOR_CHANGED_NOTE}</p>
                ) : s.latestReview ? (
                  <ReviewView review={s.latestReview} phase={s.phase} />
                ) : (
                  <p className="text-fg-muted">まだレビューを受けていません</p>
                )}
              </div>
              <OlderVersions
                older={newestFirst(artifacts.filter((a) => a.phase === s.phase && a.id !== s.latest?.id))}
                reviews={reviews}
                phase={s.phase}
              />
            </>
          )}
        </section>
      ))}
    </div>
  );
}
