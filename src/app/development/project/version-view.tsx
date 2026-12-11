"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { restoreProjectVersion } from "@/app/development/project/actions";
import type { ProjectFiles } from "@/lib/project/files";
import { sortedPaths } from "./files-reducer";
import { PreviewPane } from "./preview-pane";
import { restoreConfirmText } from "./project-editor";
import { versionDate } from "./version-list";

/** 保存した版を見る（書きかえはできない）。「この版に戻す」で書きかけをこの版の中身にする */
export function VersionView({
  userId,
  version,
  draftUpdatedAt,
}: {
  userId: string;
  version: { id: string; note: string; created_at: string; files: ProjectFiles };
  /** この画面を読みこんだときの書きかけの updated_at（そのあとほかで変わっていれば、戻すのを断る） */
  draftUpdatedAt: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const paths = sortedPaths(version.files);

  function restore() {
    if (pending || !window.confirm(restoreConfirmText(version.created_at))) return;
    setError(null);
    startTransition(async () => {
      try {
        const r = await restoreProjectVersion(version.id, draftUpdatedAt);
        if (!r.ok) {
          setError(r.message);
          return;
        }
        router.push("/development/project");
      } catch {
        setError("戻せませんでした。時間をおいてもう一度お試しください");
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="panel space-y-3 px-4 py-3">
        <p>
          <span className="font-bold">{versionDate(version.created_at)}の版</span>
          <span className="meta ml-3">{version.note || "（ひとことなし）"}</span>
        </p>
        <p className="meta text-sm">ここでは見るだけです。書きかえたいときは、この版に戻してから編集の画面で書きます。</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={restore} disabled={pending} className="btn btn-primary min-h-11">
            {pending ? "戻しています…" : "この版に戻す"}
          </button>
          <Link href="/development/project" className="btn btn-secondary min-h-11">
            編集の画面へ戻る
          </Link>
        </div>
        <p role="alert" className="text-sm text-ng">
          {error}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="version-files-heading" className="min-w-0 space-y-2">
          <h2 id="version-files-heading" className="text-lg font-bold">
            ファイル（{paths.length}）
          </h2>
          {paths.map((p) => (
            <details key={p} className="group panel" open={p === "index.html"}>
              <summary className="flex min-h-11 cursor-pointer items-center px-3 font-mono text-sm break-all">
                <span aria-hidden="true" className="mr-2 inline-block text-sm text-accent transition-transform group-open:rotate-90">▶</span>
                {p}
              </summary>
              {typeof version.files[p] === "string" ? (
                <pre className="max-h-96 overflow-auto border-t border-line p-3 text-sm">
                  <code>{version.files[p]}</code>
                </pre>
              ) : (
                <p className="meta border-t border-line p-3 text-sm">文字ではない中身なので表示しません</p>
              )}
            </details>
          ))}
        </section>
        <PreviewPane userId={userId} getFiles={() => version.files} />
      </div>
    </div>
  );
}
