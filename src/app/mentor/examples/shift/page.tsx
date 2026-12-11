import path from "node:path";
import type { Metadata } from "next";
import { requireMentor } from "@/lib/auth";
import { loadTemplateDir } from "@/lib/project/templates";
import { Nav } from "../../../_components/nav";
import { FileList } from "../../learners/[id]/project-section";
import { AnswerPreview } from "./answer-preview";

export const metadata: Metadata = { title: "作例: シフト管理 | codeship" };
// ログイン中のユーザー（メンター）を見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

/** メンター用の答えのアプリ。学習者には見せない（ここは requireMentor のあとでだけ読む） */
const ANSWER_DIR = "templates/shift-app-answer";

export default async function MentorShiftExamplePage() {
  // 先に役割を確かめる。メンターでなければ 404、ログインしていなければ /login へ。ファイルを読むのはこのあとだけ
  const { userId, profile } = await requireMentor();
  const files = loadTemplateDir(path.join(/*turbopackIgnore: true*/ process.cwd(), ANSWER_DIR));

  return (
    <>
      <Nav profile={profile} width="wide" />
      <main className="page max-w-wide space-y-8">
        <div>
          <h1 className="page-title mb-3">作例: シフト管理（答え）</h1>
          <p role="note" className="rounded border-2 border-warn bg-surface-raised px-3 py-2 font-bold">
            学習者には見せません。画面の写真やコードを学習者に送らないでください
          </p>
          <p className="mt-3 text-fg-muted">
            お試しモード（データはこのブラウザの中だけ）で動きます。Supabase にはつながりません。
          </p>
        </div>
        <section aria-labelledby="answer-run-heading" className="space-y-3">
          <h2 id="answer-run-heading" className="text-xl font-bold">
            動かして見る
          </h2>
          <AnswerPreview userId={userId} files={files} />
        </section>
        <section aria-labelledby="answer-code-heading" className="space-y-3">
          <h2 id="answer-code-heading" className="text-xl font-bold">
            コードを読む
          </h2>
          <div className="space-y-2">
            <FileList files={files} />
          </div>
        </section>
      </main>
    </>
  );
}
