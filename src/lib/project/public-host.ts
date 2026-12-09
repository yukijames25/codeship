/**
 * 公開ホスト（PUBLIC_APP_HOST）の判定と、公開ページの 404。
 * proxy.ts からも読むので、DB や server-only には触れない。
 */

/** 公開ID（crypto.randomBytes から作る 22 文字の base64url） */
export const PUBLIC_ID_RE = /^[A-Za-z0-9_-]{22}$/;

type Env = Record<string, string | undefined>;

let warnedSameHost = false;

/** NEXT_PUBLIC_SITE_URL のホスト（ポートを含む、小文字）。読めなければ null */
function mainSiteHost(env: Env): string | null {
  const url = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!url) return null;
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * 設定された公開ホスト（PUBLIC_APP_HOST、前後の空白を除く）。未設定・空なら null。
 * 本体のサイト（NEXT_PUBLIC_SITE_URL）と同じホストなら、設定の誤りとして null にする
 * （そのままだと codeship の全ページが 404 になる）。そのときは1回だけ記録する。
 */
export function configuredPublicAppHost(env: Env = process.env): string | null {
  const host = env.PUBLIC_APP_HOST?.trim();
  if (!host) return null;
  if (host.toLowerCase() === mainSiteHost(env)) {
    if (!warnedSameHost) {
      warnedSameHost = true;
      console.error("PUBLIC_APP_HOST is the same as the NEXT_PUBLIC_SITE_URL host; public pages are disabled");
    }
    return null;
  }
  return host;
}

/**
 * リクエストの Host ヘッダーが公開ホスト（configuredPublicAppHost）と完全一致するか
 * （ポートも含む。大文字小文字は区別しない）。公開ホストが無ければ常に false（公開ページを出さない）。
 */
export function isPublicAppHost(host: string | null, env: Env = process.env): boolean {
  const expected = configuredPublicAppHost(env)?.toLowerCase();
  if (!expected || !host) return false;
  return host.toLowerCase() === expected;
}

/** 公開ページの URL。手元（127.0.0.1・localhost）は http、それ以外は https */
export function publicProjectUrl(host: string, publicId: string): string {
  const name = host.replace(/:\d+$/, "").toLowerCase();
  const local = name === "127.0.0.1" || name === "localhost" || name === "[::1]";
  return `${local ? "http" : "https"}://${host}/p/${publicId}/`;
}

/** `/p/` で始まるパスか（`/p` そのものも含む） */
export function isPublicPagePath(pathname: string): boolean {
  return pathname === "/p" || pathname.startsWith("/p/");
}

export type PublicPath =
  | { kind: "redirect"; publicId: string }
  | { kind: "file"; publicId: string; path: string };

/**
 * 生のパス（デコードしない）を分ける。
 * `/p/<id>` → 末尾に `/` を足す転送、`/p/<id>/<path>` → ファイル（path はそのまま。確かめるのは loadPublishedFile）。
 */
export function parsePublicPath(pathname: string): PublicPath | null {
  const m = /^\/p\/([^/]+)(\/.*)?$/.exec(pathname);
  if (!m) return null;
  if (m[2] === undefined) return { kind: "redirect", publicId: m[1] };
  return { kind: "file", publicId: m[1], path: m[2].slice(1) };
}

/** 404 の本文。非公開・存在しない・公開ホスト以外のどれでも同じ（違いで存在が分からないように） */
export const NOT_FOUND_BODY = "Not Found";

/** 公開ページの応答に必ず付けるヘッダー */
export const PUBLIC_PAGE_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
  // 公開ページはリンクで開くだけで、どこにも埋め込まない（クリックジャッキング対策）。
  // 学習者のページは CDN の supabase-js とインラインスクリプトを使うので、frame-ancestors 以外の CSP は付けない
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
};

/** 公開ページの 404（Cookie は付けない） */
export function publicNotFoundResponse(): Response {
  return new Response(NOT_FOUND_BODY, {
    status: 404,
    headers: { ...PUBLIC_PAGE_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
  });
}
