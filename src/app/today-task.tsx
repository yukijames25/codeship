"use client";

import Link from "next/link";
import { useFirstUnread } from "@/lib/use-lesson-read";

export interface TodayTaskProps {
  userId: string;
  assignment: { id: string; title: string; day: number };
  /** その課題の解説 */
  lesson: { id: string; title: string } | null;
  /** コースの順で課題より前にある解説（0日目を含む） */
  earlierLessons: { id: string; title: string }[];
}

/** 読んだかどうかはブラウザ側にしかないので、クライアントで出し分ける。 */
export function TodayTask({ userId, assignment, lesson, earlierLessons }: TodayTaskProps) {
  // 前の解説から順に、まだ読んでいない最初の1つを案内する。課題の解説は最後に必ず候補に入れる
  const candidates =
    lesson && !earlierLessons.some((l) => l.id === lesson.id) ? [...earlierLessons, lesson] : earlierLessons;
  const unreadId = useFirstUnread(
    userId,
    candidates.map((l) => l.id),
  );
  const unread = candidates.find((l) => l.id === unreadId) ?? null;
  return (
    <div className="space-y-2">
      {unread && (
        <p>
          <Link href={`/lessons/${unread.id}`} className="font-bold text-link underline">
            まず解説を読もう: 『{unread.title}』
          </Link>
        </p>
      )}
      <Link
        href={`/assignments/${assignment.id}`}
        className="block rounded border border-line bg-surface-raised p-4 hover:bg-surface-line"
      >
        <span className="block text-sm text-fg-muted">{assignment.day}日目の目安</span>
        <span className="text-lg font-bold text-link underline">{assignment.title}</span>
      </Link>
    </div>
  );
}
