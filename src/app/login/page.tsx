import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "ログイン | codeship" };

export default function LoginPage() {
  return (
    <main className="mx-auto w-full max-w-sm p-8">
      <h1 className="mb-6 text-2xl font-bold">ログイン</h1>
      <LoginForm />
      <p className="mt-6 text-sm text-gray-600">
        codeship は招待制です。アカウントはメンターから届く招待リンクで作成します。
      </p>
    </main>
  );
}
