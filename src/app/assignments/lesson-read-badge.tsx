"use client";

import { useLessonRead } from "@/lib/use-lesson-read";

/** 読んだ解説に ✓ を出す。読んでいない・保存先が使えないときは何も出さない。 */
export function LessonReadBadge({ userId, lessonId }: { userId: string; lessonId: string }) {
  const { read } = useLessonRead(userId, lessonId);
  if (!read) return null;
  return (
    <span className="rounded border border-line-strong px-2 py-0.5 text-sm" aria-label="読みました">
      ✓
    </span>
  );
}
