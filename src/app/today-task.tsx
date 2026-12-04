"use client";

import Link from "next/link";
import { useLessonRead } from "@/lib/use-lesson-read";

export interface TodayTaskProps {
  userId: string;
  assignment: { id: string; title: string; day: number };
  lesson: { id: string; title: string } | null;
}

/** 読んだかどうかはブラウザ側にしかないので、クライアントで出し分ける。 */
export function TodayTask({ userId, assignment, lesson }: TodayTaskProps) {
  // lesson が無いときも hook は呼ぶ（空の id は読んだことにならない）
  const { read } = useLessonRead(userId, lesson?.id ?? "");
  const showLesson = lesson !== null && !read;
  return (
    <div className="space-y-2">
      {showLesson && (
        <p>
          <Link href={`/lessons/${lesson.id}`} className="font-bold underline">
            まず解説を読もう: 『{lesson.title}』
          </Link>
        </p>
      )}
      <Link
        href={`/assignments/${assignment.id}`}
        className="block rounded border border-gray-300 p-4 hover:bg-gray-50"
      >
        <span className="block text-sm text-gray-600">{assignment.day}日目の目安</span>
        <span className="text-lg font-bold underline">{assignment.title}</span>
      </Link>
    </div>
  );
}
