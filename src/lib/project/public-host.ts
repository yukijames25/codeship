/**
 * 公開ホスト（PUBLIC_APP_HOST）の判定と、公開ページの 404。
 * proxy.ts からも読むので、DB や server-only には触れない。
 */

/** 公開ID（crypto.randomBytes から作る 22 文字の base64url） */
export const PUBLIC_ID_RE = /^[A-Za-z0-9_-]{22}$/;

/**
 * リクエストの Host ヘッダーが PUBLIC_APP_HOST と完全一致するか（ポートも含む。大文字小文字は区別しない）。
 * 未設定・空なら常に false（公開ページを出さない）。
 */
export function isPublicAppHost(
  host: string | null,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const expected = env.PUBLIC_APP_HOST?.trim().toLowerCase();
  if (!expected || !host) return false;
  return host.toLowerCase() === expected;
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
};

/** 公開ページの 404（Cookie は付けない） */
export function publicNotFoundResponse(): Response {
  return new Response(NOT_FOUND_BODY, {
    status: 404,
    headers: { ...PUBLIC_PAGE_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
  });
}
