import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireMentorSignedIn } from "@/lib/auth";
import { readMentorMfaState } from "@/lib/mfa";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Nav } from "../../_components/nav";
import { FactorList, type FactorRow } from "./factor-list";

export const metadata: Metadata = { title: "二段階認証の設定 | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("ja-JP", { dateStyle: "long", timeZone: "Asia/Tokyo" });

function formatDate(iso: string | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "-" : dateFormat.format(d);
}

export default async function MentorMfaSettingsPage() {
  // 二段階認証の画面なので gate は見ない（見るとループする）。そのかわり下で aal を確かめる
  const { profile, user } = await requireMentorSignedIn();
  const supabase = await createSupabaseServerClient();
  const state = await readMentorMfaState(supabase, user);
  // 認証アプリが無ければ登録へ、コードがまだなら確認してからここへもどる
  if (!state.hasVerifiedFactor) redirect("/mentor/mfa/setup");
  if (state.currentLevel !== "aal2") redirect(`/mentor/mfa/verify?next=${encodeURIComponent("/mentor/mfa")}`);

  const byId = new Map((user.factors ?? []).map((f) => [f.id, f]));
  const factors: FactorRow[] = state.verifiedFactorIds.map((id, i) => {
    const f = byId.get(id);
    return { id, name: f?.friendly_name || `認証アプリ ${i + 1}`, createdAt: formatDate(f?.created_at) };
  });

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-form">
        <h1 className="page-title mb-3">{MFA_MESSAGES.settingsTitle}</h1>
        <p className="mb-2 text-fg-muted">{MFA_MESSAGES.settingsLead}</p>
        <p className="mb-8 text-fg-muted">{MFA_MESSAGES.settingsWarning}</p>
        <FactorList factors={factors} />
      </main>
    </>
  );
}
