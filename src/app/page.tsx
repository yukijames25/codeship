import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { daysRemaining } from "@/lib/dates";
import { Nav } from "./_components/nav";
import { getLesson } from "@/lib/content/lesson";
import { lessonsBefore } from "@/lib/course";
import { loadMyProgress } from "./_components/load-progress";
import { TodayTask } from "./today-task";

export const metadata: Metadata = { title: "ホーム | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { userId, profile } = await requireUser();
  const { assignments, course, submittedCount, nextAssignmentId } = await loadMyProgress(userId);
  const next = assignments.find((a) => a.id === nextAssignmentId);
  const nextLesson = next ? getLesson(next.lesson) : null;
  // 0日目の解説のように課題の無い解説も、読んでいなければ先に案内する
  const earlierLessons = next ? lessonsBefore(course, next.id) : [];
  const remaining = profile.targetEndDate ? daysRemaining(profile.targetEndDate) : null;

  return (
    <>
      <Nav profile={profile} />
      <main className="mx-auto w-full max-w-3xl space-y-8 p-4 sm:p-8">
        <h1 className="text-2xl font-bold">{profile.displayName}さん、こんにちは</h1>

        <section aria-labelledby="today">
          <h2 id="today" className="mb-2 text-lg font-bold">
            今日やること
          </h2>
          {next ? (
            <TodayTask
              userId={userId}
              assignment={{ id: next.id, title: next.title, day: next.day }}
              lesson={nextLesson ? { id: nextLesson.id, title: nextLesson.title } : null}
              earlierLessons={earlierLessons}
            />
          ) : (
            <p>基礎期の課題はすべて提出しました</p>
          )}
        </section>

        <section aria-labelledby="progress">
          <h2 id="progress" className="mb-2 text-lg font-bold">
            進み具合
          </h2>
          <p>
            提出済み {submittedCount} / {assignments.length} 課題
          </p>
          {remaining !== null && (
            <p className="mt-1">
              {remaining < 0 ? `目標日を${-remaining}日過ぎています` : `残り${remaining}日`}
            </p>
          )}
          <p className="mt-4">
            <Link href="/assignments" className="text-link underline">
              課題の一覧を見る
            </Link>
          </p>
        </section>
      </main>
    </>
  );
}
