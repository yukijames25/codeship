import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getPhase } from "@/lib/content/phase";
import { daysRemaining } from "@/lib/dates";
import { nextPhase, phaseStatusLabel, remainingDaysLabel } from "@/lib/development";
import { Nav } from "./_components/nav";
import { getLesson } from "@/lib/content/lesson";
import { lessonsBefore } from "@/lib/course";
import { submittedIdsOf } from "@/lib/progress";
import { ExtraAssignmentsSection } from "./_components/extra-assignments";
import { loadMyProgress } from "./_components/load-progress";
import { DevelopmentHome } from "./development-home";
import { DevelopmentTodayView, loadTodayInputs, todayComesFirst, todayViewProps } from "./development-today";
import { TargetDateSection } from "./target-date/target-date-section";
import { loadMyDevelopment } from "./development/load-development";
import { TodayTask } from "./today-task";
import { BasicsNextLink } from "./basics-next-link";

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

/**
 * 開発期のホーム（今日やること・開発期・終了日）。
 * タスク分解がまだ無いうちは、今日やることを「開発期」の欄の下に回し、先に「次は企画」などを見せる。
 */
async function DevelopmentArea({ userId, targetEndDate }: { userId: string; targetEndDate: string | null }) {
  const [{ statuses, projectSaved }, todayInputs] = await Promise.all([
    loadMyDevelopment(userId, { checkRetro: true }),
    loadTodayInputs(userId),
  ]);
  const nextId = nextPhase(statuses);
  const todayProps = todayViewProps(todayInputs.tasksStartedAt, todayInputs.tasksBody, new Date());
  const today = <DevelopmentTodayView {...todayProps} />;
  const first = todayComesFirst(todayProps);
  return (
    <>
      {first && today}
      <DevelopmentHome
        next={nextId ? { id: nextId, title: getPhase(nextId).title } : null}
        remaining={remainingDaysLabel(targetEndDate)}
        phases={statuses.map((s) => ({ id: s.phase, title: getPhase(s.phase).title, label: phaseStatusLabel(s) }))}
        projectSaved={projectSaved}
        retroReviewed={statuses.some((s) => s.phase === "retro" && s.reviewed)}
      />
      {!first && today}
      <TargetDateSection userId={userId} targetEndDate={targetEndDate} />
    </>
  );
}

export default async function HomePage() {
  const { userId, profile } = await requireUser();
  const inDevelopment = profile.phase === "development";
  const { assignments, course, byId, submittedCount, nextAssignmentId, extras, extraById } =
    await loadMyProgress(userId);
  const next = assignments.find((a) => a.id === nextAssignmentId);
  const nextLesson = next ? getLesson(next.lesson) : null;
  // 0日目の解説のように課題の無い解説も、読んでいなければ先に案内する。
  // ただし提出済みの課題より前の解説は数えない（読んだ印は端末ごとなので、別の端末で振り出しに戻さない）
  const earlierLessons = next ? lessonsBefore(course, next.id, submittedIdsOf(byId)) : [];
  const remaining = profile.targetEndDate ? daysRemaining(profile.targetEndDate) : null;

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-page space-y-12">
        <h1 className="page-title">{profile.displayName}さん、こんにちは</h1>

        {inDevelopment ? (
          <DevelopmentArea userId={userId} targetEndDate={profile.targetEndDate} />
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
              {remaining < 0 ? `目標の終了日を${-remaining}日過ぎています` : `残り${remaining}日`}
            </p>
          )}
          {inDevelopment && <BasicsNextLink next={next ? { id: next.id, title: next.title, day: next.day } : null} />}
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
        </section>

        {/* 発展課題（任意）は必須の進み具合のあと。数には入れない。無ければ何も出さない */}
        <ExtraAssignmentsSection extras={extras} byId={extraById} />
      </main>
    </>
  );
}
