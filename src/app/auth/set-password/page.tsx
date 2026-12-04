import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "パスワードの設定 | codeship" };
// セッションを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export default async function SetPasswordPage() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");

  return (
    <main className="mx-auto w-full max-w-sm p-8">
      <h1 className="mb-2 text-2xl font-bold">パスワードの設定</h1>
      <p className="mb-6 text-fg-muted">ログインに使うパスワードを決めてください（パスワードを忘れて再設定するときも、ここで新しいパスワードを決めます）。</p>
      <SetPasswordForm />
    </main>
  );
}
