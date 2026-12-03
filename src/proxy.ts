import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabasePublicEnv } from "@/lib/supabase/env";

/** ログインせずに開けるパス */
function isPublicPath(pathname: string): boolean {
  return pathname === "/login" || pathname === "/auth" || pathname.startsWith("/auth/");
}

/**
 * 未ログインのとき /login へ送るか。
 * /api/* は送らない（fetch がリダイレクト先の HTML を受け取ってしまうため）。各 API が 401 の JSON を返す。
 */
export function shouldRedirectToLogin(pathname: string, signedIn: boolean): boolean {
  if (signedIn) return false;
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  return !isPublicPath(pathname);
}

/**
 * Supabase のセッション（Cookie）を更新し、未ログインなら /login へ送る。
 * 認可の最終判断は各ページ・Server Action（requireUser / requireMentor）で行う。
 */
export async function proxy(request: NextRequest) {
  const env = readSupabasePublicEnv();
  // 環境変数がまだ無い環境（CI・プレビュー）では、全ページを落とさずにそのまま通す。
  if (!env) return NextResponse.next();

  let response = NextResponse.next({ request });

  const supabase = createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers ?? {})) {
          response.headers.set(key, value);
        }
      },
    },
  });

  // createServerClient とこの呼び出しの間に処理を挟まない（セッション更新が漏れるため）。
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);

  if (shouldRedirectToLogin(request.nextUrl.pathname, signedIn)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    const redirectResponse = NextResponse.redirect(url);
    // 更新した Cookie（ログアウト時の削除など）を引き継ぐ
    for (const cookie of response.cookies.getAll()) redirectResponse.cookies.set(cookie);
    return redirectResponse;
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
