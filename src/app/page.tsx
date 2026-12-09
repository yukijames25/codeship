import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getPhase } from "@/lib/content/phase";
import { daysRemaining } from "@/lib/dates";
import { nextPhase, phaseStatusLabel, remainingDaysLabel } from "@/lib/development";
import { Nav } from "./_components/nav";
import { getLesson } from "@/lib/content/lesson";
import { lessonsBefore } from "@/lib/course";
import { loadMyProgress } from "./_components/load-progress";
import { DevelopmentHome } from "./development-home";
import { DevelopmentToday } from "./development-today";
import { TargetDateSection } from "./target-date/target-date-section";
import { loadMyDevelopment } from "./development/load-development";
import { TodayTask } from "./today-task";

export const metadata: Metadata = { title: "ホーム | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

function EnterDevelopmentLink() {
  return (
    <Link href="/development/start" className="text-link underline underline-offset-4">
      開発期へ進む
    </Link>
  );
}

async function DevelopmentSection({ userId, targetEndDate }: { userId: string; targetEndDate: string | null }) {
  const { statuses } = await loadMyDevelopment(userId);
  const nextId = nextPhase(statuses);
  return (
    <DevelopmentHome
      next={nextId ? { id: nextId, title: getPhase(nextId).title } : null}
      remaining={remainingDaysLabel(targetEndDate)}
      phases={statuses.map((s) => ({ id: s.phase, title: getPhase(s.phase).title, label: phaseStatusLabel(s) }))}
    />
  );
}

export default async function HomePage() {
  const { userId, profile } = await requireUser();
  const inDevelopment = profile.phase === "development";
  const { assignments, course, submittedCount, nextAssignmentId } = await loadMyProgress(userId);
  const next = assignments.find((a) => a.id === nextAssignmentId);
  const nextLesson = next ? getLesson(next.lesson) : null;
  // 0日目の解説のように課題の無い解説も、読んでいなければ先に案内する
  const earlierLessons = next ? lessonsBefore(course, next.id) : [];
  const remaining = profile.targetEndDate ? daysRemaining(profile.targetEndDate) : null;

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-page space-y-12">
        <h1 className="page-title">{profile.displayName}さん、こんにちは</h1>

        {inDevelopment ? (
          <>
            <DevelopmentToday userId={userId} />
            <DevelopmentSection userId={userId} targetEndDate={profile.targetEndDate} />
            <TargetDateSection userId={userId} targetEndDate={profile.targetEndDate} />
          </>
        ) : (
          <section aria-labelledby="today">
            <h2 id="today" className="section-title">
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
              <div className="space-y-3">
                <p>基礎期の課題はすべて提出しました</p>
                <p>
                  <EnterDevelopmentLink />
                </p>
              </div>
            )}
          </section>
        )}

        <section aria-labelledby="progress">
          <h2 id="progress" className="section-title">
            {inDevelopment ? "基礎期の課題" : "進み具合"}
          </h2>
          <p>
            提出済み {submittedCount} / {assignments.length} 課題
          </p>
          {/* 開発期では、残り日数は「開発期」の欄に出す */}
          {!inDevelopment && remaining !== null && (
            <p className="mt-1">
              {remaining < 0 ? `目標日を${-remaining}日過ぎています` : `残り${remaining}日`}
            </p>
          )}
          <p className="mt-4">
            <Link href="/assignments" className="text-link underline underline-offset-4">
              課題の一覧を見る
            </Link>
          </p>
          {!inDevelopment && (
            <p className="mt-2">
              <EnterDevelopmentLink />
            </p>
          )}
          {inDevelopment && (
            <p className="mt-2">
              <Link href="/portfolio" className="text-link underline underline-offset-4">
                ポートフォリオを見る
              </Link>
            </p>
          )}
        </section>
      </main>
    </>
  );
}
