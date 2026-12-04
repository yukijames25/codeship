"use client";

import { useState, useTransition } from "react";
import type { InviteInput } from "@/lib/invite";
import { createInvite, type CreateInviteResult } from "./actions";

type CreatedLink = Extract<CreateInviteResult, { ok: true }>;

const NETWORK_ERROR = "リンクを作成できませんでした。通信状態を確かめて、もう一度お試しください（入力した内容は残っています）";

export function InviteForm() {
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [purpose, setPurpose] = useState<InviteInput["purpose"]>("job_hunting");
  const [startDate, setStartDate] = useState("");
  const [created, setCreated] = useState<CreatedLink | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setCreated(null);
    setCopyStatus(null);
    startTransition(async () => {
      let result: CreateInviteResult;
      try {
        result = await createInvite({
          email,
          displayName,
          purpose,
          startDate: startDate === "" ? null : startDate,
        });
      } catch {
        // 通信エラーなど。入力した内容は消さない
        setMessage(NETWORK_ERROR);
        return;
      }
      if (result.ok) {
        setCreated(result);
        setEmail("");
        setDisplayName("");
        setStartDate("");
      } else {
        setMessage(result.message);
      }
    });
  }

  async function handleCopy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.url);
      setCopyStatus("コピーしました");
    } catch {
      setCopyStatus("コピーできませんでした。リンクを選択してコピーしてください");
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="invite-email" className="font-medium">
            メールアドレス
          </label>
          <input
            id="invite-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded border border-line-strong px-3 py-2"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="invite-display-name" className="font-medium">
            表示名
          </label>
          <input
            id="invite-display-name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="rounded border border-line-strong px-3 py-2"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="invite-purpose" className="font-medium">
            目的
          </label>
          <select
            id="invite-purpose"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value as InviteInput["purpose"])}
            className="rounded border border-line-strong px-3 py-2"
          >
            <option value="job_hunting">就活</option>
            <option value="other">その他</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="invite-start-date" className="font-medium">
            開始日（任意）
          </label>
          <input
            id="invite-start-date"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-describedby="invite-start-date-help"
            className="rounded border border-line-strong px-3 py-2"
          />
          <p id="invite-start-date-help" className="text-sm text-fg-muted">
            入力すると、終了予定日（開始日から60日後）も設定されます。
          </p>
        </div>
        {message && (
          <p role="alert" className="text-ng">
            {message}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          aria-describedby="invite-submit-help"
          className="self-start rounded bg-accent px-4 py-2 font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60"
        >
          {pending ? "作成中…" : "招待リンクを作成"}
        </button>
        <p id="invite-submit-help" className="text-sm text-fg-muted">
          登録済みのメールアドレスなら、代わりに「パスワード再設定リンク」を作ります（学習者の記録は消えません）。
        </p>
      </form>

      {created && (
        <section aria-labelledby="invite-url-heading" className="flex flex-col gap-2 rounded border border-ok p-4">
          <h2 id="invite-url-heading" className="font-bold">
            {created.kind === "recovery" ? "パスワード再設定リンクができました" : "招待リンクができました"}
          </h2>
          {created.kind === "recovery" && (
            <p className="text-sm text-fg">
              このメールアドレスは登録済みなので、招待リンクではなく<strong>パスワード再設定リンク</strong>
              を作りました。表示名・目的・開始日は変わっていません。
            </p>
          )}
          <label htmlFor="invite-url" className="text-sm text-fg-muted">
            このリンクを LINE で学習者に送ってください。リンクは1回だけ使えます。有効期限は Supabase の設定どおり（手順書 §2-4 の設定後は24時間）です
          </label>
          <div className="flex gap-2">
            <input
              id="invite-url"
              type="text"
              readOnly
              value={created.url}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded border border-line-strong px-3 py-2 font-mono text-sm"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="rounded border border-line-strong px-4 py-2 font-medium hover:bg-surface-line"
            >
              コピー
            </button>
          </div>
          <p aria-live="polite" className="text-sm text-ok">
            {copyStatus}
          </p>
        </section>
      )}
    </div>
  );
}
