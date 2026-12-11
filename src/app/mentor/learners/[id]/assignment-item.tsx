import { ResultView } from "@/app/assignments/[id]/result-view";
import { dateTimeInTokyo } from "@/lib/dates";
import { draftToShow, showJudgeForm, type DraftRow } from "@/lib/mentor";
import type { SubmissionSummaryRow } from "@/lib/progress";
import { judgmentText, scoreLabel } from "@/lib/screen-text";
import { HISTORY_LIMIT, toSubmissionSummary, type SubmissionHistoryRow } from "@/lib/submissions/history";
import { CodeShown } from "./code-shown";
import { JudgeForm } from "./judge-form";

export type MentorSubmissionRow = SubmissionHistoryRow &
  SubmissionSummaryRow & {
    reflection: string;
    html: string;
    css: string;
    js: string;
  };

/**
 * メンターの学習者ページで、課題1つ分の提出・考察・判定・書きかけを出す。
 * 必須の課題も発展課題も、この同じ部品で出す（設計書 2026-12-11 D5）。
 */
export function MentorAssignmentItem({
  title,
  progress,
  submissions,
  draft: draftRow,
}: {
  title: string;
  /** 「最高点 …」「未提出」などの右側の文 */
  progress: string;
  /** この課題の提出（新しい順） */
  submissions: MentorSubmissionRow[];
  draft: DraftRow | undefined;
}) {
  const all = submissions;
  const subs = all.slice(0, HISTORY_LIMIT);
  const draft = draftToShow(draftRow, all[0]?.created_at);
  return (
    <li className="px-4 py-3">
      <details>
        <summary className="flex cursor-pointer flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
          <span className="font-bold break-words">{title}</span>
          <span className="meta shrink-0">{progress}</span>
        </summary>
        {draft && (
          <div className="mt-3 space-y-3">
            <p className="meta">
              {"書きかけ（最終更新 "}
              <time dateTime={draft.updated_at}>{dateTimeInTokyo(draft.updated_at)}</time>
              {"）"}
            </p>
            <CodeShown html={draft.html} css={draft.css} js={draft.js} />
          </div>
        )}
        {subs.length === 0 ? (
          <p className="mt-3 text-fg-muted">まだ提出がありません。</p>
        ) : (
          <>
            {all.length > subs.length && (
              <p className="mt-3 text-warn">
                新しい{HISTORY_LIMIT}
                回だけを出しています（全{all.length}回）
              </p>
            )}
            <ol className="mt-4 space-y-8">
              {subs.map((s) => {
                const summary = toSubmissionSummary(s);
                return (
                  <li key={s.id} className="space-y-3">
                    <p className="meta">
                      <time dateTime={s.created_at}>{dateTimeInTokyo(s.created_at)}</time>
                      {" ・ "}
                      {scoreLabel(summary)}
                    </p>
                    <ResultView result={summary} viewer="mentor" />
                    <div>
                      <h4 className="meta">考察</h4>
                      <p className="whitespace-pre-wrap break-words">{s.reflection || "（なし）"}</p>
                    </div>
                    {summary.judgments.filter(showJudgeForm).map((j) => (
                      <JudgeForm
                        key={j.criterionId}
                        submissionId={s.id}
                        criterionId={j.criterionId}
                        text={judgmentText(j)}
                        current={{
                          status: j.status,
                          by: j.by,
                          note: j.note,
                          mentorNote: j.mentorNote,
                          aiVerdict: j.aiVerdict,
                          aiMistakeId: j.aiMistakeId,
                          aiUnknown: j.aiUnknown,
                          aiNoteReplaced: j.aiNoteReplaced,
                          aiCopiedFrom: j.aiCopiedFrom,
                        }}
                      />
                    ))}
                    <CodeShown html={s.html} css={s.css} js={s.js} />
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </details>
    </li>
  );
}
