import Link from "next/link";
import { timeInTokyo, todayInTokyo } from "@/lib/dates";

export type VersionItem = { id: string; note: string; created_at: string };

/** 「12月9日 14:05」（日本時間） */
export function versionDate(iso: string): string {
  const [, m, d] = todayInTokyo(new Date(iso)).split("-").map(Number);
  return `${m}月${d}日 ${timeInTokyo(iso)}`;
}

/** 保存した版の一覧（新しい順）。開く = 中身を見る、戻す = その版の中身にする */
export function VersionListView({
  versions,
  publishedVersionId,
  disabled,
  onRestore,
}: {
  versions: VersionItem[];
  publishedVersionId: string | null;
  disabled: boolean;
  onRestore: (version: VersionItem) => void;
}) {
  return (
    <section aria-labelledby="versions-heading" className="space-y-3">
      <h2 id="versions-heading" className="section-title">
        保存した版（{versions.length}）
      </h2>
      {versions.length === 0 ? (
        <p className="meta">
          まだ版はありません。区切りのよいところで「保存（版にする）」を押すと、ここに残り、あとで戻せます。
        </p>
      ) : (
        <ul className="panel divide-y divide-line">
          {versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
              <span className="min-w-0 flex-1 basis-full sm:basis-auto">
                <span className="meta mr-3 whitespace-nowrap">{versionDate(v.created_at)}</span>
                <span className="break-words">{v.note || <span className="meta">（ひとことなし）</span>}</span>
                {v.id === publishedVersionId && (
                  <span className="ml-2 rounded bg-ok px-2 py-0.5 text-xs font-bold text-on-accent">公開中</span>
                )}
              </span>
              <span className="ml-auto flex gap-2">
                <Link
                  href={`/development/project?version=${encodeURIComponent(v.id)}`}
                  className="btn btn-secondary min-h-11"
                  aria-label={`${versionDate(v.created_at)}の版を開く`}
                >
                  開く
                </Link>
                <button
                  type="button"
                  onClick={() => onRestore(v)}
                  disabled={disabled}
                  className="btn btn-secondary min-h-11"
                  aria-label={`${versionDate(v.created_at)}の版に戻す`}
                >
                  戻す
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
