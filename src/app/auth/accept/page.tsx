import type { Metadata } from "next";
import { AcceptForm } from "./accept-form";

export const metadata: Metadata = {
  title: "招待を受ける | codeship",
  robots: { index: false, follow: false },
};

const INVALID_LINK_MESSAGE = "招待リンクが無効か期限切れです。メンターに新しいリンクをもらってください";

/**
 * 招待リンクの着地ページ。表示するだけで、ここでは招待トークンを使わない
 * （LINE のリンクプレビューが GET してもトークンが無効にならないように）。
 * トークンはボタンを押したとき（Server Action）にだけ検証する。
 * Cache-Control / X-Robots-Tag / Referrer-Policy は next.config.ts の headers() で付ける。
 */
export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token_hash: raw } = await searchParams;
  const tokenHash = typeof raw === "string" ? raw : "";

  return (
    <main className="mx-auto w-full max-w-sm p-8">
      <h1 className="mb-2 text-2xl font-bold">codeship への招待</h1>
      {tokenHash ? (
        <>
          <p className="mb-6 text-gray-700">
            メンターから codeship に招待されています。下のボタンを押すと、パスワードの設定に進みます。
          </p>
          <AcceptForm tokenHash={tokenHash} />
        </>
      ) : (
        <p role="alert" className="text-red-700">
          {INVALID_LINK_MESSAGE}
        </p>
      )}
    </main>
  );
}
