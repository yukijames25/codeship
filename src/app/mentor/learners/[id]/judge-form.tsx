"use client";

import { useState, useTransition } from "react";
import { InlineCodeText } from "@/app/_components/inline-code-text";
import { MENTOR_NOTE_MAX } from "@/lib/submissions/history";
import { judgeCriterion, type JudgeCriterionResult } from "./actions";

const NETWORK_ERROR = "判定を保存できませんでした。通信状態を確かめて、もう一度お試しください（入力した内容は残っています）";

/** 保留の基準1つを、メンターが「合っている／合っていない」で判定するフォーム */
export function JudgeForm({
  submissionId,
  criterionId,
  text,
}: {
  submissionId: string;
  criterionId: string;
  text: string;
}) {
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const noteId = `judge-note-${submissionId}-${criterionId}`;

  function judge(status: "ok" | "violated") {
    setMessage(null);
    startTransition(async () => {
      let result: JudgeCriterionResult;
      try {
        result = await judgeCriterion(submissionId, criterionId, status, note);
      } catch {
        // 通信エラーなど。入力した内容は消さない
        setMessage(NETWORK_ERROR);
        return;
      }
      // 成功したらページが読み直され、この基準は保留でなくなる（フォームは消える）
      if (!result.ok) setMessage(result.message);
    });
  }

  return (
    <div className="space-y-2 rounded border border-warn p-3">
      <p className="font-bold">
        保留の判定: <InlineCodeText text={text} />
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor={noteId} className="field-label">
          学習者へのひとこと（任意）
        </label>
        <textarea
          id={noteId}
          rows={2}
          maxLength={MENTOR_NOTE_MAX}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="field"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => judge("ok")} className="btn btn-sm btn-ok">
          合っている
        </button>
        <button type="button" disabled={pending} onClick={() => judge("violated")} className="btn btn-sm btn-danger">
          合っていない
        </button>
      </div>
      {message && (
        <p role="alert" className="text-ng">
          {message}
        </p>
      )}
    </div>
  );
}
