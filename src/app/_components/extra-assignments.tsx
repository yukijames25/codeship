import Link from "next/link";
import type { Assignment } from "@/lib/content/schema";
import { extraRecommendLabel, sortExtraAssignments } from "@/lib/course";
import type { AssignmentProgress } from "@/lib/progress";
import { progressLabel } from "@/lib/screen-text";

export const EXTRA_HEADING = "発展（任意）";

export interface ExtraAssignmentRow {
  id: string;
  title: string;
  href: string;
  /** 「おすすめ: N日目のあと」 */
  recommend: string;
  /** 提出済みなら最高点（progressLabel と同じ形）。未提出なら null */
  score: string | null;
}

/** 発展課題の欄に並べる行。おすすめの開始日の順。発展課題が無ければ空。 */
export function extraAssignmentRows(
  extras: readonly Assignment[],
  byId: Record<string, AssignmentProgress | undefined>,
): ExtraAssignmentRow[] {
  return sortExtraAssignments(extras).map((a) => {
    const p = byId[a.id];
    return {
      id: a.id,
      title: a.title,
      href: `/assignments/${a.id}`,
      recommend: extraRecommendLabel(a),
      score: p && p.attempts > 0 ? progressLabel(p) : null,
    };
  });
}

/**
 * 課題一覧とホームの最後に出す「発展（任意）」の欄（設計書 2026-12-11 D3）。
 * 発展課題が1つも無ければ何も出さない。
 */
export function ExtraAssignmentsSection({
  extras,
  byId,
}: {
  extras: readonly Assignment[];
  byId: Record<string, AssignmentProgress | undefined>;
}) {
  const rows = extraAssignmentRows(extras, byId);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="extra-assignments">
      <h2 id="extra-assignments" className="section-title">
        {EXTRA_HEADING}
      </h2>
      <p className="meta mb-3">
        早く進んだ日などに、好きなものを選んで取り組めます。出さなくても、進み具合や開発期へ進むことには影響しません。
      </p>
      <ul className="panel divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id}>
            <Link
              href={r.href}
              className="flex flex-col gap-1 px-4 py-3 hover:bg-surface-line sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
            >
              <span className="text-link underline underline-offset-4">{r.title}</span>
              <span className="meta shrink-0">
                {r.recommend}
                {r.score && `・${r.score}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
