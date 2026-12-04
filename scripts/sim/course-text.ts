import { dayHeading, progressLabel } from "../../src/lib/screen-text";
import type { SimContent } from "./content";
import { openAssignmentCommand } from "./lesson-text";
import type { SubmissionRecord } from "./state";

/** 「課題」の画面（/assignments）と同じ並びと言葉で、学ぶ順の一覧を文字で返す。 */
export function formatCourse(
  content: SimContent,
  readLessons: string[],
  submissions: { assignmentId: string; result: Pick<SubmissionRecord["result"], "score" | "status"> }[],
  /** 学習者なら、課題の命令は合言葉の出る try の命令にする（openAssignmentCommand） */
  learner = false,
): string {
  const read = new Set(readLessons);
  const blocks = content.course.map(({ day, items }) => {
    const lines = items.map((item) => {
      if (item.kind === "lesson") {
        const l = item.lesson;
        return `  解説『${l.title}』${read.has(l.id) ? " ✓" : ""}  → sim lesson ${l.id}`;
      }
      const a = item.assignment;
      const mine = submissions.filter((s) => s.assignmentId === a.id);
      const bestScore = mine.length === 0 ? null : Math.max(...mine.map((s) => s.result.score));
      const latestStatus = mine.length === 0 ? null : mine[mine.length - 1].result.status;
      return `  ${a.title}　${progressLabel({ bestScore, maxScore: a.points, latestStatus })}  → ${openAssignmentCommand(a.id, content, learner)}`;
    });
    return [dayHeading(day, "course"), ...lines].join("\n");
  });
  return blocks.join("\n\n") + "\n";
}
