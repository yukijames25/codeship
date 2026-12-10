import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireMentorSignedIn } from "@/lib/auth";
import { readMentorMfaState, safeMfaNext } from "@/lib/mfa";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Nav } from "../../../_components/nav";
import { VerifyForm, type VerifyFactorOption } from "./verify-form";

export const metadata: Metadata = { title: "確認コード | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export default async function MentorMfaVerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // 二段階認証の画面なので gate は見ない（見るとループする）
  const { profile, user } = await requireMentorSignedIn();
  const { next: rawNext } = await searchParams;
  const next = safeMfaNext(typeof rawNext === "string" ? rawNext : null);

  const supabase = await createSupabaseServerClient();
  const state = await readMentorMfaState(supabase, user);
  // もう確認ずみなら戻る先へ、認証アプリが無ければ登録へ
  if (state.currentLevel === "aal2") redirect(next);
  if (!state.hasVerifiedFactor) redirect("/mentor/mfa/setup");

  const names = new Map((user.factors ?? []).map((f) => [f.id, f.friendly_name]));
  const factors: VerifyFactorOption[] = state.verifiedFactorIds.map((id, i) => ({
    id,
    name: names.get(id) || `認証アプリ ${i + 1}`,
  }));

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-form">
        <h1 className="page-title mb-3">{MFA_MESSAGES.verifyTitle}</h1>
        <p className="mb-8 text-fg-muted">{MFA_MESSAGES.verifyLead}</p>
        <VerifyForm factors={factors} next={next} />
      </main>
    </>
  );
}
