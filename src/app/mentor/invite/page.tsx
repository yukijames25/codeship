import type { Metadata } from "next";
import { requireMentor } from "@/lib/auth";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = { title: "招待リンクの作成 | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export default async function MentorInvitePage() {
  await requireMentor();

  return (
    <main className="mx-auto w-full max-w-xl p-8">
      <h1 className="mb-2 text-2xl font-bold">招待リンクの作成</h1>
      <p className="mb-6 text-gray-700">
        学習者の情報を入力すると招待リンクができます。メールは送られないので、リンクをコピーして LINE で渡してください。
      </p>
      <InviteForm />
    </main>
  );
}
