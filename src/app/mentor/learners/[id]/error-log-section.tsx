import { dateTimeInTokyo } from "@/lib/dates";
import type { ErrorLogKind, ErrorLogRow } from "@/lib/error-log";

const KIND_LABEL: Record<ErrorLogKind, string> = {
  hint: "AI ヒント",
  review: "AI レビュー",
  artifact_save: "成果物の保存",
  project_save: "プロジェクトの保存",
  project_publish: "公開",
  submission: "提出",
};

/**
 * 学習者の最近のエラー（サーバーで失敗した理由）。メンターが「昨日保存できなかった」などの連絡を受けたときに、
 * 429・鍵・DB・Supabase の停止などを見分けるために使う。記録が無ければ欄ごと出さない。
 */
export function ErrorLogSection({ rows }: { rows: ErrorLogRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="error-log">
      <h2 id="error-log" className="section-title">
        最近のエラー
      </h2>
      <ul className="panel divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4">
            <time dateTime={r.created_at} className="meta shrink-0">
              {dateTimeInTokyo(r.created_at)}
            </time>
            <span className="shrink-0 font-bold">{KIND_LABEL[r.kind] ?? r.kind}</span>
            <span className="min-w-0 break-all font-mono text-sm">{r.detail}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
