// 同じ発言で出された並列の sim を見分けるための、時刻の読み書き。
// 並列の Bash は順に動くので、2つ目以降は前の sim が終わってすぐ（r3 では 1.21 秒以内）に始まる。
// 別の発言どうしは、最小でも 1.31 秒あいた。transcript の時刻では近すぎて分けられないので、wrapper の時刻で測る。

/** 前の sim が終わってから、これより早く呼ばれたら、同じ発言の2つ目以降の疑い（ms） */
export const SAME_TURN_MS = 250;

/** wrapper の `date +%s%3N`（13桁の ms）だけを数にする。date が %3N を知らないとき（"%3N"）などは null */
export function parseCalledAt(raw: string | undefined): number | null {
  return raw !== undefined && /^\d{13}$/.test(raw) ? Number(raw) : null;
}

/** しきい値より短い gapMs の数と、しきい値以上の最小の gapMs（無ければ null） */
export function gapStats(
  commands: { gapMs?: number }[],
  thresholdMs: number = SAME_TURN_MS,
): { below: number; minAbove: number | null } {
  const gaps = commands.flatMap((c) => (typeof c.gapMs === "number" ? [c.gapMs] : []));
  const above = gaps.filter((g) => g >= thresholdMs);
  return { below: gaps.length - above.length, minAbove: above.length ? Math.min(...above) : null };
}
