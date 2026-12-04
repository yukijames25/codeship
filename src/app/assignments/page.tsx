import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { LessonReadBadge } from "./lesson-read-badge";
import { Nav } from "../_components/nav";
import { loadMyProgress } from "../_components/load-progress";

export const metadata: Metadata = { title: "課題 | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export default async function AssignmentsPage() {
  const { userId, profile } = await requireUser();
  const { course, byId } = await loadMyProgress(userId);

  return (
    <>
      <Nav profile={profile} />
      <main className="mx-auto w-full max-w-3xl space-y-8 p-4 sm:p-8">
        <h1 className="text-2xl font-bold">課題</h1>
        {course.map(({ day, items }) => (
          <section key={day} aria-labelledby={`day-${day}`}>
            <h2 id={`day-${day}`} className="mb-2 text-lg font-bold">
              {day === 0 ? "はじめに" : `${day}日目の目安`}
            </h2>
            <ul className="divide-y divide-line rounded border border-line bg-surface-raised">
              {items.map((item) => {
                if (item.kind === "lesson") {
                  const l = item.lesson;
                  return (
                    <li key={`lesson-${l.id}`}>
                      <Link
                        href={`/lessons/${l.id}`}
                        className="flex flex-col gap-1 p-4 hover:bg-surface-line sm:flex-row sm:items-center sm:justify-between"
                      >
                        <span className="font-bold text-link underline">解説『{l.title}』</span>
                        <span className="text-sm text-fg-muted">
                          解説 <LessonReadBadge userId={userId} lessonId={l.id} />
                        </span>
                      </Link>
                    </li>
                  );
                }
                const a = item.assignment;
                const p = byId[a.id];
                return (
                  <li key={`assignment-${a.id}`}>
                    <Link
                      href={`/assignments/${a.id}`}
                      className="flex flex-col gap-1 p-4 hover:bg-surface-line sm:flex-row sm:items-center sm:justify-between"
                    >
                      <span className="font-bold text-link underline">{a.title}</span>
                      <span className="text-sm text-fg-muted">
                        {p.bestScore === null
                          ? "未提出"
                          : `最高点 ${p.bestScore}/${p.maxScore}${p.latestStatus === "partial" ? "（暫定）" : ""}`}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </main>
    </>
  );
}
