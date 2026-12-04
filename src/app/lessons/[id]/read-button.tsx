"use client";

import Link from "next/link";
import { useLessonRead } from "@/lib/use-lesson-read";

export function ReadButton({ userId, lessonId }: { userId: string; lessonId: string }) {
  const { read, markRead } = useLessonRead(userId, lessonId);
  return (
    <button
      type="button"
      onClick={markRead}
      disabled={read}
      className="rounded border border-line-strong px-4 py-2 disabled:opacity-70"
    >
      {read ? "読みました ✓" : "読んだ ✓"}
    </button>
  );
}

/** 「次へ」で先に進んだら、この解説は読んだことにする（「読んだ ✓」を押し忘れても、ホームで案内し続けない）。 */
export function NextLink({
  userId,
  lessonId,
  href,
  label,
}: {
  userId: string;
  lessonId: string;
  href: string;
  label: string;
}) {
  const { markRead } = useLessonRead(userId, lessonId);
  return (
    <Link href={href} onClick={markRead} className="text-link underline">
      {label}
    </Link>
  );
}
