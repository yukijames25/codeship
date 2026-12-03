import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const INVALID_LINK_MESSAGE = "招待リンクが無効か期限切れです。メンターに新しいリンクをもらってください";

function invalidLinkResponse(): Response {
  const html = `<!doctype html>
<html lang="ja">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>招待リンク | codeship</title></head>
<body style="font-family: sans-serif; max-width: 32rem; margin: 4rem auto; padding: 0 1rem;">
<h1 style="font-size: 1.5rem;">招待リンクを確認できませんでした</h1>
<p role="alert">${INVALID_LINK_MESSAGE}</p>
<p><a href="/login">ログイン画面へ</a></p>
</body>
</html>`;
  return new Response(html, {
    status: 400,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * 招待リンク（/auth/accept?token_hash=...&type=invite）を検証してセッションを作る。
 * 成功したら固定パス /auth/set-password へ送る（リダイレクト先をクエリから取らない）。
 */
export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  if (!tokenHash) return invalidLinkResponse();

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.verifyOtp({ type: "invite", token_hash: tokenHash });
    if (error) return invalidLinkResponse();
  } catch {
    return invalidLinkResponse();
  }

  redirect("/auth/set-password");
}
