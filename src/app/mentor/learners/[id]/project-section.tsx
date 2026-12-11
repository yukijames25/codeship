import { dateTimeInTokyo } from "@/lib/dates";
import type { ProjectFiles } from "@/lib/project/files";
import type { VersionSummary } from "@/lib/project/server";
import { UnpublishButton } from "./unpublish-button";

/** ファイルの形（キーと値の組）か。files は学習者が DB に直接入れられるので、形がおかしいこともある */
function isFilesObject(v: unknown): v is ProjectFiles {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** 2つのファイルの組が同じ中身か（キーの順番は見ない） */
function sameFiles(a: ProjectFiles, b: ProjectFiles): boolean {
  const key = (f: ProjectFiles) => JSON.stringify(Object.keys(f).sort().map((k) => [k, f[k]]));
  return key(a) === key(b);
}

/** ファイルを1つずつ文字のまま出す（最初の1つだけ開いておく）。作例のページ（/mentor/examples/shift）でも使う */
export function FileList({ files }: { files: ProjectFiles }) {
  return Object.keys(files)
    .sort()
    .map((p, i) => {
      const content = files[p];
      return (
        <details key={p} open={i === 0}>
          <summary className="cursor-pointer font-bold break-all">{p}</summary>
          {typeof content === "string" ? (
            <pre className="mt-2 max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded border border-line bg-surface-raised p-3 text-sm">
              {content}
            </pre>
          ) : (
            <p className="mt-2 text-sm text-fg-muted">文字ではない中身なので表示しません</p>
          )}
        </details>
      );
    });
}

/** 学習者のプロジェクトを、メンターが読むだけで見る。中身は文字のまま出す（HTML として描かない・iframe にしない） */
export function ProjectSection({
  project,
  versions,
  latestFiles,
  workingFiles = null,
  workingUpdatedAt = null,
  publishedUrl,
  publishedVersionId = null,
  learnerId,
}: {
  project: { name: string } | null;
  versions: VersionSummary[];
  /** 最新の版の中身。版の files は学習者が DB に直接入れられるので、文字でない値もありうる */
  latestFiles: ProjectFiles | null;
  /** 自動保存された書きかけ（版にする前の中身）。latestFiles と同じく、文字でない値もありうる */
  workingFiles?: ProjectFiles | null;
  /** 書きかけの最終更新 */
  workingUpdatedAt?: string | null;
  publishedUrl: string | null;
  /** 公開中の版の id（公開していなければ null） */
  publishedVersionId?: string | null;
  /** 学習者の id。あれば、公開中のときにメンターが公開を止めるボタンを出す */
  learnerId?: string;
}) {
  if (!project) return <p className="text-fg-muted">まだプロジェクトはありません</p>;
  const newest = versions[0];
  const oldest = versions[versions.length - 1];
  const published = publishedUrl && publishedVersionId ? versions.find((v) => v.id === publishedVersionId) : undefined;
  const latestIsPublished = published !== undefined && published.id === newest?.id;
  // 書きかけは、版がまだ無いか、最新の版と中身が違うときだけ出す（同じなら重ねて出さない）
  const working =
    isFilesObject(workingFiles) &&
    Object.keys(workingFiles).length > 0 &&
    (versions.length === 0 || !latestFiles || !sameFiles(workingFiles, latestFiles))
      ? workingFiles
      : null;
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
      {publishedUrl && learnerId && <UnpublishButton learnerId={learnerId} />}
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
                {published?.id === v.id && (
                  <span className="ml-2 rounded bg-ok px-2 py-0.5 text-sm font-bold text-on-accent">公開中</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {working && (
        <div className="space-y-2">
          <h3 className="meta">
            {"書きかけ（自動保存"}
            {workingUpdatedAt && (
              <>
                {" ・ 最終更新 "}
                <time dateTime={workingUpdatedAt}>{dateTimeInTokyo(workingUpdatedAt)}</time>
              </>
            )}
            {"）"}
          </h3>
          <FileList files={working} />
        </div>
      )}
      {latestFiles && (
        <div className="space-y-2">
          <h3 className="meta">{latestIsPublished ? "最新の版（公開中の版）のファイル" : "最新の版のファイル"}</h3>
          {published && !latestIsPublished && (
            <p className="text-sm">
              {"公開中の版（"}
              <time dateTime={published.created_at}>{dateTimeInTokyo(published.created_at)}</time>
              {"）は、ここに出している最新の版とは違います。公開中のページは上の URL で見られます。"}
            </p>
          )}
          <FileList files={latestFiles} />
        </div>
      )}
    </div>
  );
}
