import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabasePublicEnv } from "@/lib/supabase/env";
import {
  isPublicAppHost,
  isPublicPagePath,
  parsePublicPath,
  PUBLIC_ID_RE,
  publicNotFoundResponse,
} from "@/lib/project/public-host";

/** ログインせずに開けるパス */
function isPublicPath(pathname: string): boolean {
  return pathname === "/login" || pathname === "/auth" || pathname.startsWith("/auth/");
}

/** Next.js が Server Action の呼び出しに付けるヘッダー（next/dist/client/components/app-router-headers の ACTION_HEADER） */
const ACTION_HEADER = "next-action";

/**
 * Server Action の呼び出しか（ページの URL への POST で、next-action ヘッダーが付く）。
 * リダイレクトすると、クライアントは結果を受け取れずに例外になる（入力中の内容が消える）。
 */
export function isServerActionRequest(request: { method: string; headers: Headers }): boolean {
  return request.method === "POST" && request.headers.has(ACTION_HEADER);
}

/**
 * 未ログインのとき /login へ送るか。
 * /api/* は送らない（fetch がリダイレクト先の HTML を受け取ってしまうため）。各 API が 401 の JSON を返す。
 * Server Action も送らない。各アクションがログイン切れを ok:false のメッセージで返す。
 */
export function shouldRedirectToLogin(
  pathname: string,
  signedIn: boolean,
  { serverAction = false }: { serverAction?: boolean } = {},
): boolean {
  if (signedIn) return false;
  if (serverAction) return false;
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  return !isPublicPath(pathname);
}

/**
 * `//`・`\` で始まるパス、または `\` を含むパスか。
 * こうしたパスから転送先を作ると、`//evil.com` のようにブラウザが別のホストとして読む（オープンリダイレクト）。
 * Next.js が先に重ねたスラッシュを直すことに頼らず、ここで 404 にする。
 */
function isAmbiguousPath(pathname: string): boolean {
  return pathname.startsWith("//") || pathname.includes("\\");
}

/**
 * 同じオリジンのまま、パスだけを差しかえた 308。
 * URL の pathname に代入するので、パスの中身でホストが変わることはない。
 */
function samePathRedirect(request: NextRequest, pathname: string): NextResponse {
  const url = new URL(request.url);
  url.pathname = pathname;
  url.search = request.nextUrl.search;
  return NextResponse.redirect(url, 308);
}

/**
 * 公開ホスト（PUBLIC_APP_HOST）へのリクエスト。Supabase のセッション処理はしない（Cookie を読まず、付けない）。
 * `/p/<id>` は `/p/<id>/` へ 308（相対パスの `style.css` などが `/p/<id>/style.css` になるように）。
 * ほかの `/p/` はそのまま Route Handler へ。`/p/` 以外は 404。
 */
function handlePublicHost(request: NextRequest): Response {
  const { pathname } = request.nextUrl;
  if (isAmbiguousPath(pathname)) return publicNotFoundResponse();
  const parsed = parsePublicPath(pathname);
  if (!parsed) return publicNotFoundResponse();
  if (parsed.kind === "redirect") {
    // ID の形でなければ転送しない（転送先も 404 になるだけなので、ここで同じ 404 を返す）
    if (!PUBLIC_ID_RE.test(parsed.publicId)) return publicNotFoundResponse();
    return samePathRedirect(request, `/p/${parsed.publicId}/`);
  }
  return NextResponse.next();
}

/**
 * Supabase のセッション（Cookie）を更新し、未ログインなら /login へ送る。
 * 認可の最終判断は各ページ・Server Action（requireUser / requireMentor）で行う。
 *
 * ホストは Host ヘッダーで見る（request.nextUrl は 127.0.0.1 を localhost に書きかえるため、
 * 手元の公開ホスト 127.0.0.1:3000 と本体の localhost:3000 を見分けられない）。
 */
export async function proxy(request: NextRequest) {
  if (isPublicAppHost(request.headers.get("host"))) return handlePublicHost(request);

  const { pathname } = request.nextUrl;
  // 公開ページは公開ホストだけ。本体のホストでは、公開・非公開を問わず同じ 404
  if (isPublicPagePath(pathname)) return publicNotFoundResponse();
  // ふつうは Next.js が先に直す。直らずに届いたときも、転送先を作らずに 404
  if (isAmbiguousPath(pathname)) return publicNotFoundResponse();

  // next.config の skipTrailingSlashRedirect で Next.js の「末尾の / を外す 308」を止めている
  // （公開ページの /p/<id>/ を残すため）。本体はこれまでどおり外す。
  if (pathname !== "/" && pathname.endsWith("/")) {
    return samePathRedirect(request, pathname.replace(/\/+$/, "") || "/");
  }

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

  if (shouldRedirectToLogin(request.nextUrl.pathname, signedIn, { serverAction: isServerActionRequest(request) })) {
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
