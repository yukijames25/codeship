/**
 * Origin があるなら、その host が x-forwarded-host（先頭の値）か Host と同じでなければならない
 * （CSRF の多重防御。プロキシやカスタムドメインで Host が変わっても誤って拒否しないよう、Server Actions と同じく両方を見る）
 */
export function isCrossOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return true; // "null" など
  }
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = request.headers.get("host") ?? new URL(request.url).host;
  return originHost !== forwardedHost && originHost !== host;
}
