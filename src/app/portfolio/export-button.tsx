"use client";

import { portfolioFileName } from "@/lib/portfolio";

/** 「Markdown で書き出す」: サーバーで組み立てた Markdown を、ブラウザの中でファイルにして保存する。 */
export function ExportButton({ markdown }: { markdown: string }) {
  function download() {
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = portfolioFileName(new Date());
    document.body.appendChild(a);
    a.click();
    a.remove();
    // すぐに消すと、保存が始まらないブラウザがあるので少し待つ
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="space-y-2 print:hidden">
      <button type="button" onClick={download} className="btn btn-primary">
        Markdown で書き出す
      </button>
      <p className="meta">PDF にしたいときは、ブラウザの印刷から『PDF に保存』を選びます</p>
    </div>
  );
}
