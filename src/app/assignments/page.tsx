import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Nav } from "../_components/nav";
import { loadMyProgress } from "../_components/load-progress";

export const metadata: Metadata = { title: "課題 | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export default async function AssignmentsPage() {
  const { userId, profile } = await requireUser();
  const { assignments, byId } = await loadMyProgress(userId);

  const days = [...new Set(assignments.map((a) => a.day))];

  return (
    <>
      <Nav profile={profile} />
      <main className="mx-auto w-full max-w-3xl space-y-8 p-4 sm:p-8">
        <h1 className="text-2xl font-bold">課題</h1>
        {days.map((day) => (
          <section key={day} aria-labelledby={`day-${day}`}>
            <h2 id={`day-${day}`} className="mb-2 text-lg font-bold">
              {day}日目の目安
            </h2>
            <ul className="divide-y divide-gray-200 rounded border border-gray-300">
              {assignments
                .filter((a) => a.day === day)
                .map((a) => {
                  const p = byId[a.id];
                  return (
                    <li key={a.id}>
                      <Link
                        href={`/assignments/${a.id}`}
                        className="flex flex-col gap-1 p-4 hover:bg-gray-50 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <span className="font-bold underline">{a.title}</span>
                        <span className="text-sm text-gray-700">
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
