import type { FileKind } from "@/lib/content/schema";

/**
 * 正規表現の基準で調べる前に、コメントを除く。
 * - html: `<!--…-->` を空白1つに置きかえる。閉じていない `<!--` は最後までコメントとみなす（ブラウザと同じ）
 * - css / js: いまはそのまま返す
 */
export function stripComments(text: string, kind: FileKind): string {
  if (kind !== "html") return text;
  return text.replace(/<!--[\s\S]*?(?:-->|$)/g, " ");
}
