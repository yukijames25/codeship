"use client";

/** サーバーで起きたエラーの番号（digest）。サーバーのログと同じ番号なので、メンターが調べるときに使う */
function digestOf(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  const digest = (error as Error & { digest?: unknown }).digest;
  return typeof digest === "string" && digest !== "" ? digest : null;
}

export default function ErrorPage({ error, reset }: { error: unknown; reset: () => void }) {
  const digest = digestOf(error);
  return (
    <main className="page max-w-page">
      <p role="alert" className="mb-4">
        読み込みに失敗しました。少し待ってからもう一度開いてください
      </p>
      {digest && (
        <p className="meta mb-4 break-all">
          {"何度も続くときは、この番号をメンターに伝えてください: "}
          <span className="font-mono">{digest}</span>
        </p>
      )}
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
