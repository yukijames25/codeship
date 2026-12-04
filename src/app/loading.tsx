/**
 * ページを移るあいだに、すぐ出す表示（どのページにも効く）。
 * リンクを押したかどうか分からなくならないよう、画面の上の帯と文字で「読み込み中」と示す。
 */
export default function Loading() {
  return (
    <>
      <div aria-hidden className="fixed inset-x-0 top-0 z-50 h-1 animate-pulse bg-highlight" />
      <main className="page max-w-page">
        <p role="status" className="flex items-center gap-3 text-fg-muted">
          <span
            aria-hidden
            className="inline-block size-4 animate-spin rounded-full border-2 border-line border-t-highlight"
          />
          読み込んでいます…
        </p>
      </main>
    </>
  );
}
