import { dateTimeInTokyo } from "@/lib/dates";

export interface PhaseVersion {
  id: string;
  /** 古い順にふった番号（1, 2, 3…） */
  no: number;
  body: string;
  created_at: string;
}

/**
 * 保存した版の一覧（新しい順）。どの版も開くと本文を読める。
 * 本文は Markdown として描かず文字のまま出す（書いたままの形を見て、書く欄へ写せるように）。
 * 各版に id="version-…" をつけ、過去のレビューから飛べるようにする。
 */
export function PhaseVersionList({ versions }: { versions: PhaseVersion[] }) {
  if (versions.length === 0) return <p className="meta">まだ保存していません</p>;
  return (
    <ul className="panel divide-y divide-line">
      {versions.map((v, i) => (
        <li key={v.id} id={`version-${v.id}`} className="scroll-mt-4 px-4 py-2">
          <details>
            <summary className="cursor-pointer">
              <span className="font-bold">版 {v.no}</span>
              {i === 0 && <span className="meta ml-2">（最新）</span>}{" "}
              <time dateTime={v.created_at} className="meta ml-3">
                {dateTimeInTokyo(v.created_at)}
              </time>
            </summary>
            <pre className="mt-2 max-w-full whitespace-pre-wrap break-words rounded border border-line bg-surface-raised p-3 text-sm">
              {v.body}
            </pre>
          </details>
        </li>
      ))}
    </ul>
  );
}
