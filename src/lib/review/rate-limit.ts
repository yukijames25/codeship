/** 429 のとき、1 分あたりの枠（すぐ戻る）にかかったのか、1 日の枠を使い切ったのか */
export type RateLimitScope = "minute" | "day";

/** retry-after がこれ以下（秒）なら 1 分あたりの枠とみなす */
const MINUTE_SCOPE_MAX_SECONDS = 120;

/**
 * 429 の応答の retry-after（秒、または日時）から、どちらの枠かを決める。
 * ヘッダーが無い・読めないときは 1 分の枠とみなす。待って送り直すことはしない（文の出し分けにだけ使う）。
 */
export function rateLimitScope(headers: Headers, now: number = Date.now()): RateLimitScope {
  const raw = headers.get("retry-after")?.trim();
  if (!raw) return "minute";
  let seconds: number;
  if (/^\d+(\.\d+)?$/.test(raw)) {
    seconds = Number(raw);
  } else {
    const at = Date.parse(raw);
    if (Number.isNaN(at)) return "minute";
    seconds = (at - now) / 1000;
  }
  return seconds > MINUTE_SCOPE_MAX_SECONDS ? "day" : "minute";
}
