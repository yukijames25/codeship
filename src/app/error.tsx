"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="page max-w-page">
      <p role="alert" className="mb-4">
        読み込みに失敗しました。少し待ってからもう一度開いてください
      </p>
      <button
        type="button"
        onClick={() => reset()}
        className="btn btn-secondary"
      >
        もう一度試す
      </button>
    </main>
  );
}
