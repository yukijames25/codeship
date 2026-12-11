import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { loadAllAssignments, loadExtraAssignments } from "@/lib/content/load";
import { getLesson, loadAllLessons } from "@/lib/content/lesson";
import { buildCourse, extraAssignmentForLesson, nextAfterLesson, nextLinkFor } from "@/lib/course";
import { EXTRA_HEADING } from "../../_components/extra-assignments";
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

  const isExtra = lesson.track === "extra";
  // 発展課題の解説はコースの流れに無いので、「次へ」はその解説を指す発展課題（無ければ課題一覧）
  const link = isExtra
    ? nextLinkFor(extraAssignmentForLesson(loadExtraAssignments(), lesson.id))
    : nextLinkFor(nextAfterLesson(buildCourse(loadAllAssignments(), loadAllLessons()), lesson.id));

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-page space-y-8">
        <div>
          <p className="meta mb-4">
            <Link href="/assignments" className="text-link underline underline-offset-4">
              課題の一覧へ戻る
            </Link>
          </p>
          <p className="meta">
            {isExtra ? `${EXTRA_HEADING}の解説` : lesson.day === 0 ? "はじめに" : `${lesson.day}日目の解説`}
          </p>
          <h1 className="page-title">{lesson.title}</h1>
        </div>
        <LessonMarkdown body={lesson.body} />
        <div className="flex flex-wrap items-center gap-6 border-t border-line pt-8">
          <ReadButton userId={userId} lessonId={lesson.id} />
          <NextLink userId={userId} lessonId={lesson.id} href={link.href} label={link.label} />
        </div>
      </main>
    </>
  );
}
