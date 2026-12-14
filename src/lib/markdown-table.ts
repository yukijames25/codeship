const ALIGN_CELL = /^:?-+:?$/;

/**
 * Markdown の表の1行をセルに分ける。表の行でなければ null。
 * 全角の「｜」も区切りとして扱い、`\|` はセルの中の「|」に戻す。
 * 「今日やること」（development-today.ts）と書く欄（phases/structured.ts）で同じ読み方をするため、ここにまとめる。
 */
export function splitTableRow(line: string): string[] | null {
  const s = line.replace(/｜/g, "|").trim();
  if (!s.includes("|")) return null;
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && s[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (ch === "|") {
      cells.push(cell);
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell);
  // 行の両端の「|」の外側は空のセルになるので落とす
  if (s.startsWith("|")) cells.shift();
  if (s.endsWith("|") && !s.endsWith("\\|")) cells.pop();
  return cells.map((c) => c.trim());
}

/** 表の区切り行（`|---|:---:|`）か */
export function isAlignRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => ALIGN_CELL.test(c));
}
