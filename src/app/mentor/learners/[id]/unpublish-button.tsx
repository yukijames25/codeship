"use client";

import { useState, useTransition } from "react";
import { unpublishLearnerProject, type UnpublishLearnerProjectResult } from "./actions";

const CONFIRM_TEXT =
  "この学習者の公開ページを止めますか？\nいまの URL は開けなくなります。学習者がもう一度「公開」を押すと、新しい URL で公開されます。";
const NETWORK_ERROR = "公開を止められませんでした。通信状態を確かめて、もう一度お試しください";

/** メンターが学習者の公開ページを止めるボタン（学習者に連絡がつかないときの非常用） */
export function UnpublishButton({ learnerId }: { learnerId: string }) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleClick() {
    if (pending || !window.confirm(CONFIRM_TEXT)) return;
    setMessage(null);
    startTransition(async () => {
      let result: UnpublishLearnerProjectResult;
      try {
        result = await unpublishLearnerProject(learnerId);
      } catch {
        setMessage(NETWORK_ERROR);
        return;
      }
      // 成功したらページが読み直され、公開の URL とこのボタンは消える
      if (!result.ok) setMessage(result.message);
    });
  }

  return (
    <div className="space-y-2">
      <button type="button" disabled={pending} onClick={handleClick} className="btn btn-sm btn-danger">
        {pending ? "止めています…" : "公開を止める"}
      </button>
      <p className="meta">見られては困るもの（本名・キーなど）が公開されていて、学習者に連絡がつかないときに使います。</p>
      {message && (
        <p role="alert" className="text-ng">
          {message}
        </p>
      )}
    </div>
  );
}
