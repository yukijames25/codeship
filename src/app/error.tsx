"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto w-full max-w-xl p-8">
      <p role="alert" className="mb-4">
        読み込みに失敗しました。少し待ってからもう一度開いてください
      </p>
      <button
        type="button"
        onClick={() => reset()}
        className="rounded border border-line-strong px-3 py-1 hover:bg-surface-line"
      >
        もう一度試す
      </button>
    </main>
  );
}
