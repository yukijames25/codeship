import type { Metadata } from "next";
import { requireMentor } from "@/lib/auth";
import { Nav } from "../../_components/nav";
import { AiCheckForm } from "./ai-check-form";

export const metadata: Metadata = { title: "AI の接続の確認 | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

/** メンターだけ（それ以外は requireMentor が 404）。開いただけでは AI を呼ばない。 */
export default async function MentorAiCheckPage() {
  const { profile } = await requireMentor("/mentor/ai-check");

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-page">
        <h1 className="page-title mb-3">AI の接続の確認</h1>
        <p className="mb-8 text-fg-muted">
          レビューと同じ設定で、AI（Groq）にごく短い依頼を1回だけ送ります。AI_HINT_MODEL でヒントだけ別のモデルにしているときは、そのモデルにも1回送って確かめます。ボタンを押したときだけ送ります。
        </p>
        <AiCheckForm />
      </main>
    </>
  );
}
