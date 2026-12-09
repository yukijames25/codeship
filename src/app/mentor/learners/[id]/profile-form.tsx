"use client";

import { useId, useState, useTransition } from "react";
import type { LearnerProfileInput } from "@/lib/invite";
import { updateLearnerProfile, type UpdateLearnerProfileResult } from "./actions";

const NETWORK_ERROR = "保存できませんでした。通信状態を確かめて、もう一度お試しください（入力した内容は残っています）";

export interface ProfileFormProps {
  learnerId: string;
  purpose: LearnerProfileInput["purpose"];
  startDate: string | null;
  targetEndDate: string | null;
}

/** メンターが学習者の開始日・目標の終了日・目的を直すフォーム。開いたときだけ入力欄を出す。 */
export function ProfileForm(props: ProfileFormProps) {
  const uid = useId();
  const [purpose, setPurpose] = useState(props.purpose);
  const [startDate, setStartDate] = useState(props.startDate ?? "");
  const [targetEndDate, setTargetEndDate] = useState(props.targetEndDate ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setDone(null);
    startTransition(async () => {
      let result: UpdateLearnerProfileResult;
      try {
        result = await updateLearnerProfile({
          id: props.learnerId,
          purpose,
          startDate: startDate === "" ? null : startDate,
          targetEndDate: targetEndDate === "" ? null : targetEndDate,
        });
      } catch {
        setMessage(NETWORK_ERROR);
        return;
      }
      if (result.ok) setDone("保存しました");
      else setMessage(result.message);
    });
  }

  return (
    <details className="group panel">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2 font-bold">
        <span aria-hidden="true" className="inline-block text-xs text-accent transition-transform group-open:rotate-90">
          ▶
        </span>
        開始日・終了日・目的を直す
      </summary>
      {/* noValidate: ブラウザの英語の検証文ではなく、サーバーの日本語のメッセージを出す */}
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5 border-t border-line px-4 py-4">
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-start`} className="field-label">
            開始日
          </label>
          <input
            id={`${uid}-start`}
            type="date"
            value={startDate}
            onChange={(e) => { setDone(null); setStartDate(e.target.value); }}
            className="field self-start"
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-end`} className="field-label">
            目標の終了日
          </label>
          <input
            id={`${uid}-end`}
            type="date"
            value={targetEndDate}
            onChange={(e) => { setDone(null); setTargetEndDate(e.target.value); }}
            aria-describedby={`${uid}-end-help`}
            className="field self-start"
          />
          <p id={`${uid}-end-help`} className="meta">
            開始日を変えても、終了日は自動では変わりません。必要なら終了日も直してください。
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-purpose`} className="field-label">
            目的
          </label>
          <select
            id={`${uid}-purpose`}
            value={purpose}
            onChange={(e) => { setDone(null); setPurpose(e.target.value as LearnerProfileInput["purpose"]); }}
            className="field self-start"
          >
            <option value="job_hunting">就活</option>
            <option value="other">その他</option>
          </select>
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
            {pending ? "保存しています…" : "保存する"}
          </button>
        </div>
      </form>
    </details>
  );
}
