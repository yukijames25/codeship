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
      <main className="page max-w-page space-y-12">
        <h1 className="page-title">課題</h1>
        {course.map(({ day, items }) => (
          <section key={day} aria-labelledby={`day-${day}`}>
            <h2 id={`day-${day}`} className="section-title">
              {day === 0 ? "はじめに" : `${day}日目の目安`}
            </h2>
            <ul className="panel divide-y divide-line">
              {items.map((item) => {
                if (item.kind === "lesson") {
                  const l = item.lesson;
                  return (
                    <li key={`lesson-${l.id}`}>
                      <Link
                        href={`/lessons/${l.id}`}
                        className="flex flex-col gap-1 px-4 py-3 hover:bg-surface-line sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
                      >
                        <span className="text-link underline underline-offset-4">解説『{l.title}』</span>
                        <span className="meta shrink-0">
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
                      className="flex flex-col gap-1 px-4 py-3 hover:bg-surface-line sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
                    >
                      <span className="text-link underline underline-offset-4">{a.title}</span>
                      <span className="meta shrink-0">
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
