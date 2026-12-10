import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireMentorSignedIn } from "@/lib/auth";
import { verifiedTotpFactors } from "@/lib/mfa";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import { Nav } from "../../../_components/nav";
import { SetupForm } from "./setup-form";

export const metadata: Metadata = { title: "二段階認証の登録 | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export default async function MentorMfaSetupPage() {
  // 二段階認証の画面なので gate は見ない（見るとループする）
  const { profile, user } = await requireMentorSignedIn();
  // もう登録ずみなら設定の画面へ（予備の追加はそこで）
  if (verifiedTotpFactors(user).length > 0) redirect("/mentor/mfa");

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-form">
        <h1 className="page-title mb-3">{MFA_MESSAGES.setupTitle}</h1>
        <p className="mb-8 text-fg-muted">{MFA_MESSAGES.setupLead}</p>
        <SetupForm />
      </main>
    </>
  );
}
