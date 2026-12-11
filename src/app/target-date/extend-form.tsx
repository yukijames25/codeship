"use client";

import { useId, useState, useTransition } from "react";
import { TARGET_DATE_REASON_MAX } from "@/config/limits";
import { slashDate } from "@/lib/target-date";
import { extendTargetDate, type ExtendTargetDateResult } from "./actions";

const NETWORK_ERROR = "送れませんでした。通信状態を確かめて、もう一度お試しください（書いた内容は残っています）";

export interface ExtendFormProps {
  /** 選べる最初の日（日付の選択欄の min。確かめるのはサーバー） */
  minDate: string;
}

/** 目標の終了日を延ばすフォーム。開いたときだけ入力欄を出す（スマホで場所を取らないように）。 */
export function ExtendForm({ minDate }: ExtendFormProps) {
  const uid = useId();
  const [newDate, setNewDate] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setDone(null);
    startTransition(async () => {
      let result: ExtendTargetDateResult;
      try {
        result = await extendTargetDate({ newDate, reason });
      } catch {
        setMessage(NETWORK_ERROR);
        return;
      }
      if (result.ok) {
        setNewDate("");
        setReason("");
        setDone(`終了日を ${slashDate(result.targetEndDate)} にしました`);
      } else {
        setMessage(result.message);
      }
    });
  }

  return (
    <details className="group panel">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2 font-bold">
        <span aria-hidden="true" className="inline-block text-sm text-accent transition-transform group-open:rotate-90">
          ▶
        </span>
        終了日を延ばす
      </summary>
      {/* noValidate: ブラウザの英語の検証文ではなく、サーバーの日本語のメッセージを出す */}
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5 border-t border-line px-4 py-4">
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-date`} className="field-label">
            新しい終了日
          </label>
          <input
            id={`${uid}-date`}
            type="date"
            min={minDate}
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
            className="field self-start"
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-reason`} className="field-label">
            延ばす理由
          </label>
          <textarea
            id={`${uid}-reason`}
            rows={3}
            maxLength={TARGET_DATE_REASON_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-describedby={`${uid}-reason-count`}
            className="field"
          />
          <p id={`${uid}-reason-count`} className="meta">
            {/* サーバー（DB の char_length）と同じく、コードポイントで数える */}
            {[...reason].length} / {TARGET_DATE_REASON_MAX}字
          </p>
        </div>
        {message && (
          <p role="alert" className="text-ng">
            {message}
          </p>
        )}
        <p aria-live="polite" className="text-ok empty:-mb-5">
          {done}
        </p>
        <div>
          <button type="submit" disabled={pending} className="btn btn-primary w-full sm:w-auto">
            {pending ? "送っています…" : "終了日を延ばす"}
          </button>
        </div>
      </form>
    </details>
  );
}
