import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { needsMfaForPasswordChange, PASSWORD_MFA_VERIFY_URL } from "@/lib/mfa";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "パスワードの設定 | codeship" };
// セッションを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export default async function SetPasswordPage() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  // 認証アプリを登録ずみのメンターが aal1（再設定リンクで入った）なら、入力の前にコードを確かめる。
  // 読めない（"error"）ときはページを出す。止めるのは action（updateUser の前にもう一度確かめる）。
  if ((await needsMfaForPasswordChange(supabase)) === "verify") redirect(PASSWORD_MFA_VERIFY_URL);

  return (
    <main className="page max-w-form">
      <h1 className="page-title mb-3">パスワードの設定</h1>
      <p className="mb-8 text-fg-muted">ログインに使うパスワードを決めてください（パスワードを忘れて再設定するときも、ここで新しいパスワードを決めます）。</p>
      <SetPasswordForm />
    </main>
  );
}
