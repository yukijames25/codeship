/** 学習者が書いたコードを文字としてそのまま出す（HTML として解釈しない）。空の欄は出さない */
export function CodeShown({ html, css, js }: { html: string; css: string; js: string }) {
  const parts = [
    { label: "HTML", code: html },
    { label: "CSS", code: css },
    { label: "JS", code: js },
  ].filter((p) => p.code.trim() !== "");
  if (parts.length === 0) return <p className="text-fg-muted">（コードはありません）</p>;
  return (
    <div className="space-y-3">
      {parts.map((p) => (
        <div key={p.label}>
          <h4 className="meta">{p.label}</h4>
          <pre className="overflow-x-auto rounded border border-line bg-surface-raised p-3 text-sm">
            <code>{p.code}</code>
          </pre>
        </div>
      ))}
    </div>
  );
}
