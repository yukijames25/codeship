/** コードの行数の合計が、これを超えたら弾く */
export const HINT_MAX_CODE_BLOCK_LINES = 4;
/** 学習者のファイルにないコード行が、この文字数以上なら弾く */
export const HINT_LONG_CODE_LINE = 40;

export type CodeCheckResult =
  | { ok: true }
  | { ok: false; reason: "too_many_code_lines" | "new_long_code_line" };

/** ``` か ~~~ で始まる行（囲みの始まり・終わりの候補） */
const FENCE = /^\s*(`{3,}|~{3,})(.*)$/;
/** インラインコード（`x`・``x``・1 行の ```x```） */
const INLINE_CODE = /(`+)([^`\n]+?)\1(?!`)/g;
/** 4 文字下げかタブ下げの行 */
const INDENTED = /^( {4}|\t)/;
/** 日本語の文字（かな・漢字・全角の記号） */
const JAPANESE = /[　-〿぀-ヿ㐀-䶿一-鿿＀-￯]/;
/** 文字列とコメント（中の日本語は「日本語の文」として扱わない） */
const LITERALS = /(["'])(?:\\.|(?!\1).)*\1|\/\/.*$|\/\*.*?\*\/|<!--.*?-->/g;
/** 囲まれていない部分のうち、コードらしいもの（前後の空白を除いた文に当てる） */
const CODE_LIKE = [
  /[;{}]$/,
  /=>/,
  /^<\/?[a-zA-Z]/,
  /^(const|let|var|function|if|else|for|while|switch|case|return|import|export|class)\b/,
  /^(document|window|console)\./,
  /^[\w$.]+\(.*\)[\w$.()]*;?$/,
  /^[\w$.[\]]+\s*[-+*/]?=(?!=)/,
];

function normalize(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function length(s: string): number {
  return Array.from(s).length;
}

function looksLikeCode(s: string): boolean {
  const t = s.trim();
  return t !== "" && CODE_LIKE.some((re) => re.test(t));
}

/** 文字列とコメントの外にある、最初の日本語の位置（無ければ -1） */
function japaneseIndex(line: string): number {
  const masked = line.replace(LITERALS, (m) => "_".repeat(m.length));
  return masked.search(JAPANESE);
}

/**
 * AI の応答にコードが多すぎないかを調べる。
 * - コードの行（空行は数えない）の合計が 4 行を超える → too_many_code_lines
 *   数える行 = ``` / ~~~ の囲みの中の行・4 文字下げかタブ下げの行・囲まれていないコードらしい行
 *   （下げた行と囲まれていない行は、文字列とコメントの外に日本語があれば説明の文として数えない）
 * - 学習者のファイルにない 40 文字以上のコード行が 1 行でもある → new_long_code_line
 *   コード行 = 上の行・インラインコード・日本語の文の前にあるコードらしい部分
 */
export function codeCheck(text: string, files: Record<string, string>): CodeCheckResult {
  let lineCount = 0;
  const codeLines: string[] = [];
  let fence: string | null = null;

  for (const line of text.split(/\r?\n/)) {
    const f = line.match(FENCE);
    if (fence !== null) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === "") {
        fence = null;
      } else if (line.trim() !== "") {
        lineCount++;
        codeLines.push(line);
      }
      continue;
    }
    // 同じ行の中で閉じている ``` は囲みではなく、インラインコードとして扱う
    if (f && !f[2].includes(f[1])) {
      fence = f[1];
      continue;
    }

    for (const m of line.matchAll(INLINE_CODE)) codeLines.push(m[2]);
    const outside = line.replace(INLINE_CODE, " ");
    if (outside.trim() === "") continue;

    const indented = INDENTED.test(outside);
    const jp = japaneseIndex(outside);
    if (jp === -1) {
      if (indented || looksLikeCode(outside)) {
        lineCount++;
        codeLines.push(outside);
      }
    } else {
      // 日本語の説明の文。前にコードらしい部分があれば、その部分だけを長さの決まりで見る
      const prefix = outside.slice(0, jp);
      if (looksLikeCode(prefix)) codeLines.push(prefix);
    }
  }

  if (lineCount > HINT_MAX_CODE_BLOCK_LINES) {
    return { ok: false, reason: "too_many_code_lines" };
  }

  const learner = Object.values(files).map(normalize);
  for (const raw of codeLines) {
    const line = normalize(raw);
    if (length(line) < HINT_LONG_CODE_LINE) continue;
    if (!learner.some((f) => f.includes(line))) return { ok: false, reason: "new_long_code_line" };
  }
  return { ok: true };
}
