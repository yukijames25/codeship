import { tokenizer, tokTypes } from "acorn";
import type { FileKind } from "@/lib/content/schema";

/**
 * 正規表現の基準で調べる前に、コメントを除く。
 * - html: `<!--…-->` を空白1つに置きかえる。閉じていない `<!--` は最後までコメントとみなす（ブラウザと同じ）
 * - css: `/*` から、それを閉じる `*` と `/` までを空白1つに置きかえる。閉じていない `/*` は最後までコメントとみなす（ブラウザと同じ）
 * - js: acorn の字句解析で見つけたコメントを空白1つに置きかえる。文字列の中の `//` は消さない。
 *   字句解析でエラーになったときは、そのまま返す
 */
export function stripComments(text: string, kind: FileKind): string {
  if (kind === "html") return text.replace(/<!--[\s\S]*?(?:-->|$)/g, " ");
  if (kind === "css") return text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, " ");
  return stripJsComments(text);
}

function stripJsComments(js: string): string {
  const ranges: [number, number][] = [];
  try {
    const tokens = tokenizer(js, {
      ecmaVersion: "latest",
      onComment: (_block, _text, start, end) => ranges.push([start, end]),
    });
    // 最後まで読み進めて、コメントをすべて集める
    while (tokens.getToken().type !== tokTypes.eof);
  } catch {
    return js;
  }
  let out = "";
  let pos = 0;
  for (const [start, end] of ranges) {
    out += js.slice(pos, start) + " ";
    pos = end;
  }
  return out + js.slice(pos);
}
