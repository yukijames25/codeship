import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { loadAllAssignments } from "@/lib/content/load";
import { getLesson, loadAllLessons } from "@/lib/content/lesson";
import { buildCourse, nextAfterLesson, nextLinkFor } from "@/lib/course";
import { Nav } from "../../_components/nav";
import { LessonMarkdown } from "../_components/lesson-markdown";
import { NextLink, ReadButton } from "./read-button";

// ログイン中のユーザーごとの画面なので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await props.params;
  const lesson = getLesson(id);
  return { title: `${lesson?.title ?? "解説"} | codeship` };
}

export default async function LessonPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { userId, profile } = await requireUser();
  const lesson = getLesson(id);
  if (!lesson) notFound();

  const course = buildCourse(loadAllAssignments(), loadAllLessons());
  const link = nextLinkFor(nextAfterLesson(course, lesson.id));

  return (
    <>
      <Nav profile={profile} />
      <main className="mx-auto w-full max-w-3xl space-y-8 p-4 sm:p-8">
        <div>
          <p className="mb-1 text-sm">
            <Link href="/assignments" className="text-link underline">
              課題の一覧へ戻る
            </Link>
          </p>
          <p className="text-sm text-fg-muted">{lesson.day === 0 ? "はじめに" : `${lesson.day}日目の解説`}</p>
          <h1 className="text-2xl font-bold">{lesson.title}</h1>
        </div>
        <LessonMarkdown body={lesson.body} />
        <div className="flex flex-wrap items-center gap-4 border-t border-line pt-6">
          <ReadButton userId={userId} lessonId={lesson.id} />
          <NextLink userId={userId} lessonId={lesson.id} href={link.href} label={link.label} />
        </div>
      </main>
    </>
  );
}
