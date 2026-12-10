import type { Metadata } from "next";
import { requireMentor } from "@/lib/auth";
import { todayInTokyo } from "@/lib/dates";
import { Nav } from "../../_components/nav";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = { title: "招待リンクの作成 | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export default async function MentorInvitePage() {
  const { profile } = await requireMentor("/mentor/invite");

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-page">
        <h1 className="page-title mb-3">招待リンクの作成</h1>
        <p className="mb-8 text-fg-muted">
          学習者の情報を入力すると招待リンクができます。メールは送られないので、リンクをコピーして
          LINE で渡してください。
        </p>
        <InviteForm defaultStartDate={todayInTokyo()} />
      </main>
    </>
  );
}
