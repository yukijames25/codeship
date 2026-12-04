// 同じ発言で出された並列の sim を見分けるための、時刻の読み書き。
// 並列の Bash は順に動くので、2つ目以降は前の sim が終わってすぐ（r3 では 1.21 秒以内）に始まる。
// 別の発言どうしは、最小でも 1.31 秒あいた。transcript の時刻では近すぎて分けられないので、wrapper の時刻で測る。

/** 前の sim が終わってから、これより早く呼ばれたら、同じ発言の2つ目以降の疑い（ms） */
export const SAME_TURN_MS = 250;

/** 1つの sim が動いている間に作る sim.lock が、これより古ければ、落ちた sim の残りとして取り直す（ms） */
export const BUSY_STALE_MS = 10 * 60_000;

export const SAME_SHELL_MESSAGE =
  "sim の命令は、1回に1つだけ打ちます。この命令は動かしませんでした。前の命令の結果を読んでから、この命令だけを、もう一度打ちます。";

export const SAME_TURN_MESSAGE =
  "sim の命令は、1回に1つだけ打ちます。前の命令の結果を読む前に、この命令が届きました。この命令は動かしませんでした。前の命令の結果を読んでから、この命令だけを、もう一度打ちます。";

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
