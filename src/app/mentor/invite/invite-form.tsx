"use client";

import { useState, useTransition } from "react";
import type { InviteInput } from "@/lib/invite";
import { createInvite, type CreateInviteResult } from "./actions";

type CreatedLink = Extract<CreateInviteResult, { ok: true }>;

const NETWORK_ERROR = "リンクを作成できませんでした。通信状態を確かめて、もう一度お試しください（入力した内容は残っています）";

export interface InviteFormProps {
  /** 開始日の初期値（日本時間の今日。YYYY-MM-DD） */
  defaultStartDate: string;
}

export function InviteForm({ defaultStartDate }: InviteFormProps) {
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [purpose, setPurpose] = useState<InviteInput["purpose"]>("job_hunting");
  const [startDate, setStartDate] = useState(defaultStartDate);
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
        setStartDate(defaultStartDate);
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
      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <label htmlFor="invite-email" className="field-label">
            メールアドレス
          </label>
          <input
            id="invite-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="field"
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="invite-display-name" className="field-label">
            表示名
          </label>
          <input
            id="invite-display-name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="field"
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="invite-purpose" className="field-label">
            目的
          </label>
          <select
            id="invite-purpose"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value as InviteInput["purpose"])}
            className="field"
          >
            <option value="job_hunting">就活</option>
            <option value="other">その他</option>
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="invite-start-date" className="field-label">
            開始日
          </label>
          <input
            id="invite-start-date"
            type="date"
            required
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-describedby="invite-start-date-help"
            className="field"
          />
          <p id="invite-start-date-help" className="meta">
            終了予定日（開始日から60日後）も設定されます。あとからメンターの「学習者の進捗」画面で直せます。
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
          className="btn btn-primary self-start"
        >
          {pending ? "作成中…" : "招待リンクを作成"}
        </button>
        <p id="invite-submit-help" className="meta -mt-3">
          登録済みのメールアドレスなら、代わりに「パスワード再設定リンク」を作ります（学習者の記録は消えません）。
        </p>
      </form>

      {created && (
        <section aria-labelledby="invite-url-heading" className="flex flex-col gap-3 rounded border border-ok p-4">
          <h2 id="invite-url-heading" className="text-lg font-bold">
            {created.kind === "recovery" ? "パスワード再設定リンクができました" : "招待リンクができました"}
          </h2>
          {created.kind === "recovery" && (
            <p className="text-fg">
              このメールアドレスは登録済みなので、招待リンクではなく<strong>パスワード再設定リンク</strong>
              を作りました。表示名・目的・開始日は変わっていません。
            </p>
          )}
          <label htmlFor="invite-url" className="meta">
            このリンクを LINE で学習者に送ってください。リンクは1回だけ使えます。有効期限は Supabase の設定どおり（手順書 §2-4 の設定後は24時間）です
          </label>
          <div className="flex gap-2">
            <input
              id="invite-url"
              type="text"
              readOnly
              value={created.url}
              onFocus={(e) => e.currentTarget.select()}
              className="field min-w-0 flex-1 font-mono text-sm"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="btn btn-secondary"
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
