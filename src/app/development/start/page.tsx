import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Nav } from "@/app/_components/nav";
import { loadMyProgress } from "@/app/_components/load-progress";
import { requireUser } from "@/lib/auth";
import { EnterForm } from "./enter-form";

export const metadata: Metadata = { title: "開発期へ進む | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export default async function DevelopmentStartPage() {
  const { userId, profile } = await requireUser();
  if (profile.phase === "development") redirect("/");

  const { assignments, submittedCount } = await loadMyProgress(userId);
  const unsubmitted = assignments.length - submittedCount;

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-page space-y-8">
        <div>
          <p className="meta mb-4">
            <Link href="/" className="text-link underline underline-offset-4">
              ホームへ戻る
            </Link>
          </p>
          <h1 className="page-title">開発期へ進む</h1>
        </div>

        <div className="space-y-3">
          <p>
            開発期では、自分で作るアプリの「企画」「要件定義」「設計」「タスク分解」を順に書きます。書いたものは保存でき、AI
            にレビューしてもらえます。
          </p>
          {unsubmitted > 0 && (
            <p className="panel border-l-4 border-l-warn px-4 py-3">
              未提出の課題が {unsubmitted} 個あります。進んでも、基礎期の課題はあとから解けます
            </p>
          )}
        </div>

        <EnterForm />
      </main>
    </>
  );
}
