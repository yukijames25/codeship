import { dateTimeInTokyo } from "@/lib/dates";
import type { ProjectFiles } from "@/lib/project/files";
import type { VersionSummary } from "@/lib/project/server";

/** 学習者のプロジェクトを、メンターが読むだけで見る。中身は文字のまま出す（HTML として描かない・iframe にしない） */
export function ProjectSection({
  project,
  versions,
  latestFiles,
  publishedUrl,
}: {
  project: { name: string } | null;
  versions: VersionSummary[];
  latestFiles: ProjectFiles | null;
  publishedUrl: string | null;
}) {
  if (!project) return <p className="text-fg-muted">まだプロジェクトはありません</p>;
  const newest = versions[0];
  const oldest = versions[versions.length - 1];
  const paths = latestFiles ? Object.keys(latestFiles).sort() : [];
  return (
    <div className="panel space-y-4 px-4 py-3">
      <p className="font-bold break-words">{project.name}</p>
      <p className="break-words">
        <span className="meta">公開: </span>
        {publishedUrl ? (
          <a
            href={publishedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-link underline underline-offset-4 break-all"
          >
            {publishedUrl}
          </a>
        ) : (
          "公開していません"
        )}
      </p>
      {versions.length === 0 ? (
        <p className="text-fg-muted">まだ版がありません</p>
      ) : (
        <>
          <p className="meta">
            {`${versions.length}版 ・ 最初 `}
            <time dateTime={oldest.created_at}>{dateTimeInTokyo(oldest.created_at)}</time>
            {" ・ 最新 "}
            <time dateTime={newest.created_at}>{dateTimeInTokyo(newest.created_at)}</time>
          </p>
          <ul className="space-y-1">
            {versions.map((v) => (
              <li key={v.id} className="break-words">
                <time dateTime={v.created_at} className="meta">
                  {dateTimeInTokyo(v.created_at)}
                </time>
                {" ・ "}
                {v.note || "（ひとことなし）"}
              </li>
            ))}
          </ul>
        </>
      )}
      {latestFiles && (
        <div className="space-y-2">
          <h4 className="meta">最新の版のファイル</h4>
          {paths.map((p, i) => (
            <details key={p} open={i === 0}>
              <summary className="cursor-pointer font-bold break-all">{p}</summary>
              <pre className="mt-2 max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded border border-line bg-surface-raised p-3 text-sm">
                {latestFiles[p]}
              </pre>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
