"use client";

import { useState, useTransition } from "react";
import { InlineCodeText } from "@/app/_components/inline-code-text";
import type { Judgment } from "@/lib/grading/grade";
import { MENTOR_NOTE_MAX } from "@/lib/submissions/history";
import { judgeCriterion, type JudgeCriterionResult } from "./actions";

const NETWORK_ERROR = "判定を保存できませんでした。通信状態を確かめて、もう一度お試しください（入力した内容は残っています）";

// メンターの画面だけに出す文（学習者には出さない）
const STATUS_TEXT: Record<Judgment["status"], string> = {
  ok: "合っている",
  violated: "合っていない",
  pending: "保留",
};
const BY_TEXT: Record<NonNullable<Judgment["by"]>, string> = {
  ai: "AI",
  rule: "考察が空のときの決まり",
  mentor: "メンター",
};
const COPIED_TEXT = "考察が前の提出と同じなので、前の判定を写しました";
const NOTE_REPLACED_TEXT = "AI のひとことが使えず、決まった文にしました";
const UNKNOWN_TEXT = "保存庫に無い間違い（どの例にも当たりませんでした）";
const SAVED_TEXT = "判定を保存しました";

export type JudgeFormCurrent = Pick<
  Judgment,
  | "status"
  | "by"
  | "note"
  | "mentorNote"
  | "aiVerdict"
  | "aiMistakeId"
  | "aiUnknown"
  | "aiNoteReplaced"
  | "aiCopiedFrom"
>;

/**
 * 保留の基準、または AI・決まり・メンターが判定した基準1つを、メンターが判定・確認・書きかえるフォーム。
 * 保存したあともフォームは残り、何度でも書きかえられる。
 */
export function JudgeForm({
  submissionId,
  criterionId,
  text,
  current,
}: {
  submissionId: string;
  criterionId: string;
  text: string;
  /** 今の判定。無い・pending なら保留の判定として出す */
  current?: JudgeFormCurrent;
}) {
  // メンターの判定を書きかえるときは、今のひとことを埋めておく（空で保存するとひとことが消えるため）
  const [note, setNote] = useState(current?.mentorNote ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const noteId = `judge-note-${submissionId}-${criterionId}`;
  const judged = current && current.status !== "pending" ? current : null;
  const verdict = judged && judged.status !== "pending" ? judged.status : null;
  // 今のメンターの判定（ボタンの aria-pressed に使う）。メンターの判定でなければ null
  const mentorVerdict = judged?.by === "mentor" ? verdict : null;

  function judge(status: "ok" | "violated") {
    setMessage(null);
    setSaved(false);
    startTransition(async () => {
      let result: JudgeCriterionResult;
      try {
        // note はメンター自身の textarea の値。AI のひとこと（current.note）は渡さない（§6.3 で残る）
        result = await judgeCriterion(submissionId, criterionId, status, note);
      } catch {
        // 通信エラーなど。入力した内容は消さない
        setMessage(NETWORK_ERROR);
        return;
      }
      // 成功したらページが読み直され、この基準はメンターの判定になる（フォームは残るので、保存できたと出す）
      if (result.ok) setSaved(true);
      else setMessage(result.message);
    });
  }

  return (
    <div className="space-y-2 rounded border border-warn p-3">
      <p className="font-bold">
        {judged?.by === "mentor" ? "メンターの判定を直す" : judged ? "AI の判定を見る・直す" : "保留の判定"}:{" "}
        <InlineCodeText text={text} />
      </p>
      {judged && (
        <div className="space-y-1">
          <p>
            {"今の判定: "}
            {STATUS_TEXT[judged.status]}
            {judged.by && `（${BY_TEXT[judged.by]}）`}
          </p>
          {judged.aiVerdict && <p className="meta">AI の判定: {STATUS_TEXT[judged.aiVerdict]}</p>}
          {judged.note && (
            <p className="whitespace-pre-wrap break-words">
              {judged.by === "mentor" && judged.aiVerdict ? "AI のひとこと: " : "ひとこと: "}
              {judged.note}
            </p>
          )}
          {judged.aiMistakeId && <p className="meta break-words">保存庫の例: {judged.aiMistakeId}</p>}
          {judged.aiUnknown && <p className="text-warn">{UNKNOWN_TEXT}</p>}
          {judged.aiNoteReplaced && <p className="meta">{NOTE_REPLACED_TEXT}</p>}
          {judged.aiCopiedFrom && <p className="meta">{COPIED_TEXT}</p>}
        </div>
      )}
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
        {judged?.by === "ai" && verdict && (
          <button type="button" disabled={pending} onClick={() => judge(verdict)} className="btn btn-sm">
            AI の判定のままにする（確認済み）
          </button>
        )}
        <button
          type="button"
          disabled={pending}
          onClick={() => judge("ok")}
          aria-pressed={mentorVerdict ? mentorVerdict === "ok" : undefined}
          className="btn btn-sm btn-ok"
        >
          合っている
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => judge("violated")}
          aria-pressed={mentorVerdict ? mentorVerdict === "violated" : undefined}
          className="btn btn-sm btn-danger"
        >
          合っていない
        </button>
      </div>
      {saved && <p role="status">{SAVED_TEXT}</p>}
      {message && (
        <p role="alert" className="text-ng">
          {message}
        </p>
      )}
    </div>
  );
}
