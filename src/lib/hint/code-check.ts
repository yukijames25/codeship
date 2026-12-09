/** コードブロック（``` で囲まれた部分）の行数の合計が、これを超えたら弾く */
export const HINT_MAX_CODE_BLOCK_LINES = 4;
/** 学習者のファイルにないコード行が、この文字数以上なら弾く */
export const HINT_LONG_CODE_LINE = 40;

export type CodeCheckResult =
  | { ok: true }
  | { ok: false; reason: "too_many_code_lines" | "new_long_code_line" };

const FENCE = /^\s*```/;
const INLINE_CODE = /`([^`\n]+)`/g;
/** 囲まれていない行のうち、コードらしい行（日本語の説明文は当たらない形だけ） */
const CODE_LIKE = [
  /[;{}]\s*$/,
  /=>/,
  /^\s*<\/?[a-zA-Z]/,
  /^\s*(const|let|var|function|if|for|while|return|import|export)\b/,
  /^\s*(document|window|console)\./,
  /^[\w$.]+\([^)]*\)\s*;?\s*$/,
];

function normalize(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function length(s: string): number {
  return Array.from(s).length;
}

/**
 * AI の応答にコードが多すぎないかを調べる。
 * - コードブロックの中の行（空行は数えない）の合計が 4 行を超える → too_many_code_lines
 * - 学習者のファイルにない 40 文字以上のコード行が 1 行でもある → new_long_code_line
 *   コード行 = コードブロックの中の行・インラインコード・囲まれていないコードらしい行
 */
export function codeCheck(text: string, files: Record<string, string>): CodeCheckResult {
  const blockLines: string[] = [];
  const codeLines: string[] = [];
  let inBlock = false;

  for (const line of text.split(/\r?\n/)) {
    if (FENCE.test(line)) {
      inBlock = !inBlock;
      continue;
    }
    if (inBlock) {
      if (line.trim() !== "") {
        blockLines.push(line);
        codeLines.push(line);
      }
      continue;
    }
    for (const m of line.matchAll(INLINE_CODE)) codeLines.push(m[1]);
    const outside = line.replace(INLINE_CODE, "");
    if (CODE_LIKE.some((re) => re.test(outside))) codeLines.push(outside);
  }

  if (blockLines.length > HINT_MAX_CODE_BLOCK_LINES) {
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
