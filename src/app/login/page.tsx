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
    <main className="mx-auto w-full max-w-sm p-8">
      <h1 className="mb-6 text-2xl font-bold">ログイン</h1>
      {profileMissing && (
        <p role="alert" className="mb-4 text-red-700">
          {PROFILE_MISSING_MESSAGE}
        </p>
      )}
      <LoginForm />
      <p className="mt-6 text-sm text-gray-600">
        codeship は招待制です。アカウントはメンターから届く招待リンクで作成します。
      </p>
    </main>
  );
}
