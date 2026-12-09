"use client";

import { useState } from "react";

export type Busy = "version" | "publish" | "unpublish" | "restore" | null;
export type Message = { text: string; tone: "info" | "error" } | null;

/** 公開の欄（見た目だけ。公開する・やめるは ProjectEditor が行う） */
export function PublishPanelView({
  url,
  busy,
  conflict,
  message,
  onPublish,
  onUnpublish,
}: {
  /** 公開中の URL。公開していなければ null */
  url: string | null;
  busy: Busy;
  /** 別の画面で変わったあと（公開すると古い中身で上書きしてしまうので押せない） */
  conflict: boolean;
  message: Message;
  onPublish: () => void;
  onUnpublish: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section aria-labelledby="publish-heading" className="panel space-y-3 px-4 py-3">
      <h2 id="publish-heading" className="font-bold">
        公開
      </h2>
      <p className="meta text-sm">
        「公開」を押すと、いまの内容を版として保存し、その版をだれでも見られる URL で公開します。あとで書きかえても、もう一度「公開」を押すまで公開中のページは変わりません。
      </p>
      {url ? (
        <div className="space-y-2">
          <p className="text-sm">
            <span className="font-bold text-ok">公開中です。</span>この URL を伝えると、ログインしなくても見られます。
          </p>
          <p className="rounded bg-surface px-3 py-2 font-mono text-sm break-all">
            <a href={url} target="_blank" rel="noreferrer" className="text-link underline underline-offset-4">
              {url}
            </a>
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copy} className="btn btn-secondary min-h-11">
              {copied ? "コピーしました" : "URL をコピー"}
            </button>
            <button
              type="button"
              onClick={onPublish}
              disabled={busy !== null || conflict}
              className="btn btn-secondary min-h-11"
            >
              {busy === "publish" ? "公開しています…" : "いまの内容で公開し直す"}
            </button>
            <button
              type="button"
              onClick={onUnpublish}
              disabled={busy !== null}
              className="btn btn-secondary min-h-11 text-ng"
            >
              {busy === "unpublish" ? "やめています…" : "公開をやめる"}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="meta text-sm">まだ公開していません。</p>
          <button
            type="button"
            onClick={onPublish}
            disabled={busy !== null || conflict}
            className="btn btn-secondary min-h-11"
          >
            {busy === "publish" ? "公開しています…" : "公開する"}
          </button>
        </div>
      )}
      <p role="status" aria-live="polite" className={`text-sm ${message?.tone === "error" ? "text-ng" : ""}`}>
        {message?.text}
      </p>
    </section>
  );
}
