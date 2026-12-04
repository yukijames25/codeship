"use client";

import { useLessonRead } from "@/lib/use-lesson-read";

export function ReadButton({ userId, lessonId }: { userId: string; lessonId: string }) {
  const { read, markRead } = useLessonRead(userId, lessonId);
  return (
    <button
      type="button"
      onClick={markRead}
      disabled={read}
      className="rounded border border-gray-400 px-4 py-2 disabled:opacity-70"
    >
      {read ? "読みました ✓" : "読んだ ✓"}
    </button>
  );
}
