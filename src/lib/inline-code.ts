/** 文章の一部。code が true なら、バッククォートで囲まれていた部分（バッククォートは含まない） */
export interface TextPart {
  text: string;
  code: boolean;
}

// 同じ行の中で、1文字以上をはさんだ `…` の組だけをコードとみなす
const CODE_SPAN = /`([^`\n]+)`/g;

/**
 * 課題の基準・考察の問いなど、ふつうの文字列の中の `コード` を切り出す。
 * 対になっていないバッククォートは、そのまま文字として残す。HTML としては解釈しない。
 */
export function splitInlineCode(source: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of source.matchAll(CODE_SPAN)) {
    const start = m.index;
    if (start > last) parts.push({ text: source.slice(last, start), code: false });
    parts.push({ text: m[1], code: true });
    last = start + m[0].length;
  }
  if (last < source.length) parts.push({ text: source.slice(last), code: false });
  return parts;
}
