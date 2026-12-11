/**
 * 学習者の文章から区切りの印を取り除く（区切りを偽ってデータの外に出られないように）。
 * 取り除いてできた印も消す。印の一覧は使う側（レビュー・考察の採点）が渡す。
 */
export function stripMarkers(text: string, markers: readonly string[]): string {
  let out = text;
  for (;;) {
    const next = markers.reduce((s, m) => s.split(m).join(""), out);
    if (next === out) return out;
    out = next;
  }
}
