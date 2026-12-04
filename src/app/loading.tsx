/**
 * ページを移るあいだに、すぐ出す表示（どのページにも効く）。
 * リンクを押したかどうか分からなくならないよう、画面の上の帯と文字で「読み込み中」と示す。
 * 速く移れたときにちらつかないよう、200ms たってから現れる（その間は何も見えない）。
 * 注意: ここから先の notFound() は HTTP 200 で返る（Next の loading.js の仕様）。404 の状態を当てにしないこと。
 */
export default function Loading() {
  return (
    <>
      <div
        aria-hidden
        className="loading-delayed fixed inset-x-0 top-0 z-50 h-1 animate-pulse bg-highlight"
      />
      <main className="loading-delayed page max-w-page">
        <p role="status" className="flex items-center gap-3 text-fg-muted">
          <span
            aria-hidden
            className="inline-block size-4 motion-safe:animate-spin rounded-full border-2 border-line border-t-highlight"
          />
          読み込んでいます…
        </p>
      </main>
    </>
  );
}
