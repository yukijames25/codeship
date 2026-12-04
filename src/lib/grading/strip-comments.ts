import { tokenizer, tokTypes } from "acorn";
import { parse as parseLoose } from "acorn-loose";
import type { FileKind } from "@/lib/content/schema";

/**
 * 正規表現の基準で調べる前に、コメントを除く。
 * - html: `<!--…-->` を空白1つに置きかえる。閉じていない `<!--` は最後までコメントとみなす（ブラウザと同じ）
 * - css: `/*` から、それを閉じる `*` と `/` までを空白1つに置きかえる。閉じていない `/*` は最後までコメントとみなす（ブラウザと同じ）
 * - js: acorn の字句解析で見つけたコメントを空白1つに置きかえる。文字列の中の `//` は消さない。
 *   字句解析でエラーになったとき（全角の `；` など）は、acorn-loose で読み直してコメントを見つける。
 *   acorn-loose でも読めないときだけ、そのまま返す
 */
export function stripComments(text: string, kind: FileKind): string {
  if (kind === "html") return text.replace(/<!--[\s\S]*?(?:-->|$)/g, " ");
  if (kind === "css") return text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, " ");
  return stripJsComments(text);
}

function stripJsComments(js: string): string {
  const ranges = jsCommentRanges(js);
  if (ranges === null) return js;
  let out = "";
  let pos = 0;
  for (const [start, end] of ranges) {
    if (start < pos) continue;
    out += js.slice(pos, start) + " ";
    pos = end;
  }
  return out + js.slice(pos);
}

/** コメントの範囲を、始まりの順に並べて返す。どちらの方法でも読めないときは null */
function jsCommentRanges(js: string): [number, number][] | null {
  const ranges: [number, number][] = [];
  const onComment = (_block: boolean, _text: string, start: number, end: number) => {
    ranges.push([start, end]);
  };
  try {
    const tokens = tokenizer(js, { ecmaVersion: "latest", onComment });
    // 最後まで読み進めて、コメントをすべて集める
    while (tokens.getToken().type !== tokTypes.eof);
    return ranges;
  } catch {
    ranges.length = 0;
  }
  try {
    parseLoose(js, { ecmaVersion: "latest", onComment });
  } catch {
    return null;
  }
  // acorn-loose は読み直しで同じコメントを2回知らせることがあるので、並べて重なりを除く
  return ranges.sort((a, b) => a[0] - b[0]);
}
