"use client";

import Link from "next/link";
import { useState } from "react";

export type Busy = "version" | "publish" | "unpublish" | "restore" | "lib" | null;
export type Message = { text: string; tone: "info" | "error" } | null;

export const COPY_FAILED_TEXT = "コピーできませんでした。URL を選んでコピーしてください（スマホでは長押し）";

/** URL をクリップボードに写す。使えない・断られたときは "failed" */
export async function copyUrl(
  url: string,
  clipboard: Pick<Clipboard, "writeText"> | undefined = typeof navigator === "undefined" ? undefined : navigator.clipboard,
): Promise<"copied" | "failed"> {
  try {
    if (!clipboard) return "failed";
    await clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}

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
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copied = copyState === "copied";

  async function copy() {
    if (!url) return;
    const result = await copyUrl(url);
    setCopyState(result);
    if (result === "copied") setTimeout(() => setCopyState("idle"), 3000);
  }

  return (
    <section aria-labelledby="publish-heading" className="panel min-w-0 space-y-3 px-4 py-3">
      <h2 id="publish-heading" className="font-bold">
        公開
      </h2>
      <p className="meta text-sm">
        今の内容を版にして、だれでも見られる URL で公開します。あとで書きかえても、もう一度公開するまで公開中のページは変わりません。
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
          <p role="status" aria-live="polite" className="text-sm text-ng">
            {copyState === "failed" ? COPY_FAILED_TEXT : null}
          </p>
          <p className="text-sm">
            使ってもらって区切りがついたら、振り返りを書きます。
            <br />
            <Link href="/development/retro" className="font-bold text-link underline underline-offset-4">
              振り返りを書く
            </Link>
            <Link href="/portfolio" className="ml-4 text-link underline underline-offset-4">
              ポートフォリオを見る
            </Link>
          </p>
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
