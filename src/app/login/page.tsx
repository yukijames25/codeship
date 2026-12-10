import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { readSupabasePublicEnv } from "@/lib/supabase/env";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "ログイン | codeship" };

const PROFILE_MISSING_MESSAGE = "アカウントの情報が見つかりません。メンターに連絡してください";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { error } = await searchParams;
  const profileMissing = error === "profile";

  // ログイン済みならホームへ。ただしプロフィールが無くて戻ってきた場合はループするので送り返さない。
  // 環境変数がまだ無い環境では確認を飛ばしてフォームだけ出す。
  if (!profileMissing && readSupabasePublicEnv()) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    if (data.user) redirect("/");
  }

  return (
    <main className="page max-w-form">
      <h1 className="page-title mb-8">ログイン</h1>
      {profileMissing && (
        <p role="alert" className="mb-4 text-ng">
          {PROFILE_MISSING_MESSAGE}
        </p>
      )}
      <LoginForm />
      <p className="meta mt-8">
        codeship は招待制です。アカウントはメンターから届く招待リンクで作成します。
      </p>
      <p className="meta mt-2">
        パスワードを忘れたときは、メンターに連絡してください。再設定用のリンクを送ってもらえます。
      </p>
    </main>
  );
}
