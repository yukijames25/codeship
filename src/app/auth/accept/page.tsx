import type { Metadata } from "next";
import Link from "next/link";
import { parseAcceptType, type AcceptType } from "@/lib/invite";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { logoutBeforeAccept } from "./actions";
import { AcceptForm } from "./accept-form";

export const metadata: Metadata = {
  title: "リンクの確認 | codeship",
  robots: { index: false, follow: false },
};
// ログイン中かどうかを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

const TEXT: Record<AcceptType, { heading: string; lead: string; invalid: string }> = {
  invite: {
    heading: "codeship への招待",
    lead: "メンターから codeship に招待されています。下のボタンを押すと、パスワードの設定に進みます。",
    invalid: "招待リンクが無効か期限切れです。メンターに新しいリンクをもらってください",
  },
  recovery: {
    heading: "パスワードの再設定",
    lead: "メンターからパスワード再設定のリンクが届いています。下のボタンを押すと、新しいパスワードの設定に進みます。",
    invalid: "パスワード再設定リンクが無効か期限切れです。メンターに新しいリンクをもらってください",
  },
};

/** ログイン中のユーザーのメールアドレス。未ログイン・確認できないときは null。 */
async function currentUserEmail(): Promise<string | null> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    if (!data?.user) return null;
    return data.user.email ?? "（メールアドレス不明）";
  } catch {
    return null;
  }
}

/**
 * 招待リンク・パスワード再設定リンクの着地ページ。表示するだけで、ここではトークンを使わない
 * （LINE のリンクプレビューが GET してもトークンが無効にならないように）。
 * トークンはボタンを押したとき（Server Action）にだけ検証する。
 * Cache-Control / X-Robots-Tag / Referrer-Policy は next.config.ts の headers() で付ける。
 */
export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token_hash: raw, type: rawType } = await searchParams;
  const tokenHash = typeof raw === "string" ? raw : "";
  const type = parseAcceptType(rawType);
  const text = TEXT[type];

  if (!tokenHash) {
    return (
      <main className="mx-auto w-full max-w-sm p-8">
        <h1 className="mb-2 text-2xl font-bold">{text.heading}</h1>
        <p role="alert" className="mb-4 text-ng">
          {text.invalid}
        </p>
        <Link href="/login" className="text-link underline">
          ログイン画面へ
        </Link>
      </main>
    );
  }

  const signedInAs = await currentUserEmail();

  return (
    <main className="mx-auto w-full max-w-sm p-8">
      <h1 className="mb-2 text-2xl font-bold">{text.heading}</h1>
      {signedInAs ? (
        <>
          <p role="alert" className="mb-4 text-ng">
            いま {signedInAs} でログイン中です。このリンクは、受け取った本人が開いてください。
          </p>
          <p className="mb-6 text-fg-muted">
            本人の場合は、ログアウトしてから続けてください（このリンクはまだ使われていません）。
          </p>
          <form action={logoutBeforeAccept}>
            <input type="hidden" name="token_hash" value={tokenHash} />
            <input type="hidden" name="type" value={type} />
            <button
              type="submit"
              className="rounded border border-line-strong px-4 py-2 font-medium hover:bg-surface-line"
            >
              ログアウトして続ける
            </button>
          </form>
        </>
      ) : (
        <>
          <p className="mb-6 text-fg-muted">{text.lead}</p>
          <AcceptForm tokenHash={tokenHash} type={type} />
        </>
      )}
    </main>
  );
}
