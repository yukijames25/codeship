/**
 * サーバーが描画ごとに付ける ID を覚えておく（ブラウザの中だけ）。
 * Next.js はブラウザの「戻る・進む」で、前に受け取った描画結果をそのまま使い回す。
 * 同じ ID をもう一度見たら、その画面の内容は古い可能性がある。
 */
const seen = new Set<string>();

/** 初めて見た ID なら false を返して覚える。前にも見た ID（＝使い回された描画）なら true。 */
export function markRenderSeen(renderId: string): boolean {
  if (seen.has(renderId)) return true;
  seen.add(renderId);
  return false;
}
