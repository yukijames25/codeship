"use client";

import { useState, useTransition } from "react";
import { createRecoveryLink, type CreateRecoveryLinkResult } from "./actions";

const NETWORK_ERROR = "リンクを作成できませんでした。通信状態を確かめて、もう一度お試しください";

/** 登録済みのメールで、学習者のパスワード再設定リンクを作る（メールアドレスを打ち直さなくてよい） */
export function RecoveryLinkForm({ learnerId }: { learnerId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const urlId = `recovery-url-${learnerId}`;

  function handleCreate() {
    setMessage(null);
    setUrl(null);
    setCopyStatus(null);
    startTransition(async () => {
      let result: CreateRecoveryLinkResult;
      try {
        result = await createRecoveryLink(learnerId);
      } catch {
        setMessage(NETWORK_ERROR);
        return;
      }
      if (result.ok) setUrl(result.url);
      else setMessage(result.message);
    });
  }

  async function handleCopy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus("コピーしました");
    } catch {
      setCopyStatus("コピーできませんでした。リンクを選択してコピーしてください");
    }
  }

  return (
    <div className="space-y-2">
      <button type="button" disabled={pending} onClick={handleCreate} className="btn btn-sm btn-secondary">
        {pending ? "作成中…" : "パスワード再設定リンクを作る"}
      </button>
      {message && (
        <p role="alert" className="text-ng">
          {message}
        </p>
      )}
      {url && (
        <div className="space-y-2 rounded border border-ok p-3">
          <label htmlFor={urlId} className="meta">
            このリンクを LINE で学習者に送ってください。リンクは1回だけ使えます。記録は消えません
          </label>
          <div className="flex gap-2">
            <input
              id={urlId}
              type="text"
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              className="field min-w-0 flex-1 font-mono text-sm"
            />
            <button type="button" onClick={handleCopy} className="btn btn-secondary">
              コピー
            </button>
          </div>
          <p aria-live="polite" className="text-sm text-ok">
            {copyStatus}
          </p>
        </div>
      )}
    </div>
  );
}
