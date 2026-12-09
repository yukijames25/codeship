import { instrumentLoops } from "@/lib/runner/instrument";

/**
 * 学習者の HTML の中のインライン JS（`<script>` の中身と `on*="..."` 属性）にループガードを差し込む。
 *
 * HTML を組み立て直さず、元の文字列のうち JS の部分だけを置き換える。そのために HTML を
 * 簡単に読む（コメント・開始タグと属性・終了タグ・`<script>` と RAWTEXT/RCDATA 要素の中身を区別する）。
 * 読み方がブラウザとずれる珍しい書き方では差し込まれないだけで、HTML の意味は変えない。
 *
 * 範囲外: `javascript:` URL（`<a href="javascript:...">`）、`src` 付きの `<script>`、
 * 文字列から作るコード（eval / new Function / setTimeout("...")）にはガードが入らない。
 */
export function instrumentHtml(html: string, firstId: number): { html: string; loops: number } {
  const edits: { start: number; end: number; text: string }[] = [];
  let nextId = firstId;

  /** JS を差し込み、ループがあれば置き換え後の文字列を返す */
  function instrument(js: string, isHandler: boolean): string | null {
    const r = instrumentLoops(js, { firstId: nextId, allowReturnOutsideFunction: isHandler });
    if (!r.ok || r.loops === 0) return null;
    nextId += r.loops;
    return r.code;
  }

  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt < 0) break;
    const next = html[lt + 1] ?? "";

    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (next === "!" || next === "?" || next === "/") {
      // DOCTYPE・処理命令もどき・終了タグ: `>` まで読み飛ばす
      const end = html.indexOf(">", lt + 1);
      i = end < 0 ? n : end + 1;
      continue;
    }
    if (!/[a-zA-Z]/.test(next)) {
      i = lt + 1;
      continue;
    }

    const tag = readStartTag(html, lt);
    const name = tag.name.toLowerCase();

    for (const attr of tag.attrs) {
      if (!attr.name.toLowerCase().startsWith("on") || attr.value === null) continue;
      const decoded = decodeAttribute(attr.value);
      if (decoded === null) continue;
      const code = instrument(decoded, true);
      if (code === null) continue;
      edits.push({ start: attr.valueStart, end: attr.valueEnd, text: `"${encodeAttribute(code)}"` });
    }

    if (name === "script") {
      const close = findClosingTag(html, "script", tag.end);
      const contentEnd = close < 0 ? n : close;
      if (isClassicOrModuleJs(tag.attrs)) {
        const code = instrument(html.slice(tag.end, contentEnd), false);
        if (code !== null) edits.push({ start: tag.end, end: contentEnd, text: code });
      }
      i = contentEnd;
    } else if (name === "plaintext") {
      i = n;
    } else if (RAW_TEXT_ELEMENTS.has(name)) {
      const close = findClosingTag(html, name, tag.end);
      i = close < 0 ? n : close;
    } else {
      i = tag.end;
    }
  }

  let out = html;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }
  return { html: out, loops: nextId - firstId };
}

/** 中身をタグとして読まない要素（RAWTEXT / RCDATA。noscript はスクリプト有効時の扱い） */
export const RAW_TEXT_ELEMENTS = new Set(["style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript"]);

const JS_MIME_TYPES = new Set([
  "",
  "module",
  "text/javascript",
  "application/javascript",
  "application/ecmascript",
  "application/x-javascript",
  "application/x-ecmascript",
  "text/ecmascript",
  "text/jscript",
  "text/livescript",
  "text/x-javascript",
  "text/x-ecmascript",
  "text/javascript1.0",
  "text/javascript1.1",
  "text/javascript1.2",
  "text/javascript1.3",
  "text/javascript1.4",
  "text/javascript1.5",
]);

export interface Attr {
  name: string;
  /** 属性値（文字参照はそのまま）。値の無い属性は null */
  value: string | null;
  /** 値の範囲（引用符を含む） */
  valueStart: number;
  valueEnd: number;
}

function isClassicOrModuleJs(attrs: Attr[]): boolean {
  const find = (name: string) => attrs.find((a) => a.name.toLowerCase() === name);
  if (find("src")) return false;
  const type = find("type");
  if (!type || type.value === null) return true;
  return JS_MIME_TYPES.has(type.value.trim().toLowerCase());
}

/** `</name` の後に空白・`/`・`>` が続く位置（無ければ -1） */
export function findClosingTag(html: string, name: string, from: number): number {
  const re = new RegExp(`</${name}[\\t\\n\\f\\r />]`, "gi");
  re.lastIndex = from;
  const m = re.exec(html);
  return m ? m.index : -1;
}

const isSpace = (c: string) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";

/** `<` の位置から開始タグを読む。end は `>` の次（閉じていなければ文字列の長さ） */
export function readStartTag(html: string, lt: number): { name: string; attrs: Attr[]; end: number } {
  const n = html.length;
  let i = lt + 1;
  while (i < n && !isSpace(html[i]) && html[i] !== "/" && html[i] !== ">") i++;
  const name = html.slice(lt + 1, i);
  const attrs: Attr[] = [];

  while (i < n) {
    while (i < n && (isSpace(html[i]) || html[i] === "/")) i++;
    if (i >= n) break;
    if (html[i] === ">") return { name, attrs, end: i + 1 };

    const nameStart = i;
    i++; // 1文字目は `=` でも名前に含める（HTML の仕様どおり）
    while (i < n && !isSpace(html[i]) && html[i] !== "/" && html[i] !== ">" && html[i] !== "=") i++;
    const attrName = html.slice(nameStart, i);

    let j = i;
    while (j < n && isSpace(html[j])) j++;
    if (html[j] !== "=") {
      attrs.push({ name: attrName, value: null, valueStart: i, valueEnd: i });
      continue;
    }
    j++;
    while (j < n && isSpace(html[j])) j++;
    const q = html[j];
    if (q === '"' || q === "'") {
      const close = html.indexOf(q, j + 1);
      const end = close < 0 ? n : close;
      attrs.push({ name: attrName, value: html.slice(j + 1, end), valueStart: j, valueEnd: close < 0 ? n : close + 1 });
      i = close < 0 ? n : close + 1;
    } else {
      let k = j;
      while (k < n && !isSpace(html[k]) && html[k] !== ">") k++;
      attrs.push({ name: attrName, value: html.slice(j, k), valueStart: j, valueEnd: k });
      i = k;
    }
  }
  return { name, attrs, end: n };
}

const NAMED_REFS: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" };

/** 属性値の文字参照を読む。知らない参照があれば null（その属性には触らない） */
export function decodeAttribute(raw: string): string | null {
  let failed = false;
  const out = raw.replace(/&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*)?(;?)/g, (whole, ref, semi) => {
    if (ref === undefined) return whole; // ただの `&`
    if (semi !== ";") {
      failed = true;
      return whole;
    }
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      // 0・C1 制御文字域（ブラウザは Windows-1252 として読み替える）・サロゲート・範囲外は扱わない
      if (!(code > 0 && code <= 0x10ffff) || (code >= 0x80 && code <= 0x9f) || (code >= 0xd800 && code <= 0xdfff)) {
        failed = true;
        return whole;
      }
      return String.fromCodePoint(code);
    }
    const v = NAMED_REFS[ref];
    if (v === undefined) {
      failed = true;
      return whole;
    }
    return v;
  });
  return failed ? null : out;
}

function encodeAttribute(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}
