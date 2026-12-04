import { splitInlineCode } from "@/lib/inline-code";

/**
 * 文字列の中の `コード` を、解説と同じインラインコードの見た目で出す。
 * React の要素として組み立てるので、< や & はそのまま文字として表示される（生の HTML は使わない）。
 */
export function InlineCodeText({ text }: { text: string }) {
  return (
    <>
      {splitInlineCode(text).map((part, i) =>
        part.code ? (
          <code key={i} className="code-inline">
            {part.text}
          </code>
        ) : (
          part.text
        ),
      )}
    </>
  );
}
