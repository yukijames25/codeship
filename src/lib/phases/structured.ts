/**
 * 開発期の書く欄を「項目ごと」に分けるための純粋な関数（設計書 2026-12-14-dev-entry-structured-form-design.md）。
 * ひな形の文字列から欄の形を読み（parseTemplate）、欄の値 ⇄ 本文（Markdown）を行き来する。
 * クライアントとサーバー（content:check）の両方で使うので、node:fs も React も使わない。
 */
import { isAlignRow, splitTableRow } from "@/lib/markdown-table";

export class TemplateShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateShapeError";
  }
}

export type Part =
  | { kind: "text"; key: string; hint: string | null }
  | { kind: "item"; key: string; label: string }
  | { kind: "list"; key: string; ordered: boolean; label: string | null; example: string | null }
  | { kind: "blanks"; key: string; line: string; pieces: string[] } // pieces.length = ○の数 + 1
  | { kind: "fixed"; line: string }
  | { kind: "table"; key: string; header: string[]; separator: string; seed: string[][] };

export interface Container {
  key: string;
  heading: string;
  parts: Part[];
}
export interface RepeatGroup {
  key: string; // "s1.r"
  placeholder: string; // "（画面{n}の名前）" か "（しまうものの名前）"
  nameLabel: string; // "画面の名前" / "使う人" / "しまうものの名前"
  minEntries: number; // ひな形の中の数
  parts: Part[]; // 鍵は "p0" から（文・項目・一覧だけ）
}
export interface Section extends Container {
  headingPieces: string[] | null; // ○ を含む見出しなら split("○")
  subsections: Container[]; // 鍵は "s2.u0"…
  repeat: RepeatGroup | null;
}
export interface TemplateShape {
  title: string;
  root: Container;
  sections: Section[];
}

export interface RepeatEntry {
  name: string;
  values: Record<string, string>;
}
export type FieldValue = string | string[] | string[][] | RepeatEntry[];
export type FormValues = Record<string, FieldValue>;
export type OpenResult = { ok: true; values: FormValues } | { ok: false; reason: string };

// ---- 行の形 ----

const BLANK = "○";
/** 見出し（行の頭から #、そのあとに空白か行の終わり）。####### 以上は見出しにしない */
const HEADING = /^(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
/** 文の行の頭の # を逃がした形（\# メモ） */
const ESCAPED_HEADING = /^\\(#{1,6}(?:[ \t]|$))/;
const WHOLE_PAREN = /^（[^（）]*）$/;
const MARKER = /^(?:[-*+]|\d+\.)(?:[ \t]+|$)/;
const SYMBOL_ONLY = /^(?:[-*+]|\d+\.)$/;
const TEMPLATE_ITEM = /^[-*][ \t]+(.+?)[:：][ \t]*$/;
const TEMPLATE_LIST_EXAMPLE = /^([-*+]|\d+\.)[ \t]+(.+)$/;
const TEMPLATE_LABEL = /^(.+?)[:：][ \t]*$/;
const BODY_ITEM = /^[-*][ \t]+(.+?)[:：][ \t]*(.*)$/;
const BODY_LABEL = /^([^\s].*?)[:：][ \t]*(.*)$/;

function isBlankLine(line: string): boolean {
  return line.trim() === "";
}

function isTableLine(line: string): boolean {
  const t = line.trimStart();
  return t.startsWith("|") || t.startsWith("｜");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 文字列の空白のところは、空白の数がちがっても当たるようにした正規表現の断片 */
function looseLiteral(s: string): string {
  return s
    .split(/\s+/)
    .map(escapeRegExp)
    .join("\\s*");
}

/** ○ の所を (.*?) にした正規表現（行の前後の空白は取ってから当てる） */
function blanksPattern(pieces: string[]): RegExp {
  const lead = pieces[0].trimStart();
  const tail = pieces[pieces.length - 1].trimEnd();
  const parts = pieces.map((p, i) => (i === 0 ? lead : i === pieces.length - 1 ? tail : p));
  return new RegExp(`^${parts.map(looseLiteral).join("(.*?)")}$`);
}

function matchBlanks(pieces: string[], text: string): string[] | null {
  const m = text.trim().match(blanksPattern(pieces));
  if (!m) return null;
  return m.slice(1).map((v) => {
    const t = v.trim();
    return t === BLANK ? "" : t;
  });
}

/** 行の頭の記号（- * + 1.）を 1 つ取る */
function stripMarker(s: string): string {
  return s.replace(MARKER, "");
}

/** 見出し・名前の最後の（…）を取る。「困りごと（一文で）」→「困りごと」 */
export function headingKey(text: string): string {
  return text.replace(/（[^（）]*）\s*$/, "").trim();
}

const WORD_SPLIT = /[\s（）()：:+、,]+/;

/** ○ の入力欄の読み上げの名前「直前の語（直後の語）」 */
export function blankAriaLabel(pieces: string[], index: number): string {
  const before = (pieces[index] ?? "").split(WORD_SPLIT).filter(Boolean).at(-1) ?? "";
  const after = (pieces[index + 1] ?? "").split(WORD_SPLIT).filter(Boolean)[0] ?? "";
  if (before && after) return `${before}（${after}）`;
  return before || after || `${index + 1}つ目の書き込む所`;
}

// ---- ひな形を読む ----

function placeholderOf(heading: string): string {
  return heading.replace(/\d+/, "{n}");
}

function nameLabelOf(heading: string): string {
  return heading.replace(/^（/, "").replace(/）$/, "").replace(/\d+/g, "");
}

/** 入れ物の中の行を部品にする（設計書 §4.2） */
function parseParts(
  lines: string[],
  keyOf: (index: number) => string,
  opts: { defaultText: boolean; repeat: boolean },
): Part[] {
  const parts: Part[] = [];
  let i = 0;
  const where = (line: string) => `「${line}」`;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (line === "") {
      i++;
      continue;
    }
    let m: RegExpMatchArray | null;
    if (WHOLE_PAREN.test(line)) {
      if (parts.some((p) => p.kind === "text")) {
        throw new TemplateShapeError(`1つの入れ物に（）の文が2つあります（${where(line)}）`);
      }
      parts.push({ kind: "text", key: keyOf(parts.length), hint: line.slice(1, -1) });
      i++;
    } else if ((m = line.match(TEMPLATE_ITEM))) {
      parts.push({ kind: "item", key: keyOf(parts.length), label: m[1].trim() });
      i++;
    } else if (SYMBOL_ONLY.test(line)) {
      parts.push({ kind: "list", key: keyOf(parts.length), ordered: /^\d/.test(line), label: null, example: null });
      i++;
    } else if ((m = line.match(TEMPLATE_LIST_EXAMPLE))) {
      parts.push({ kind: "list", key: keyOf(parts.length), ordered: /^\d/.test(m[1]), label: null, example: m[2].trim() });
      i++;
    } else if ((m = line.match(TEMPLATE_LABEL))) {
      const next = (lines[i + 1] ?? "").trim();
      const listMatch = SYMBOL_ONLY.test(next) ? [next, next] : next.match(TEMPLATE_LIST_EXAMPLE);
      if (!listMatch) {
        throw new TemplateShapeError(`「:」で終わる行のすぐ下に「-」の行がありません（${where(line)}）`);
      }
      const ordered = /^\d/.test(listMatch[1] ?? next);
      const example = SYMBOL_ONLY.test(next) ? null : (listMatch[2] ?? "").trim() || null;
      parts.push({ kind: "list", key: keyOf(parts.length), ordered, label: m[1].trim(), example });
      i += 2;
    } else if (line.includes(BLANK)) {
      if (opts.repeat) throw new TemplateShapeError(`増やせるまとまりの中に ○ は置けません（${where(line)}）`);
      parts.push({ kind: "blanks", key: keyOf(parts.length), line, pieces: line.split(BLANK) });
      i++;
    } else if (isTableLine(line)) {
      if (opts.repeat) throw new TemplateShapeError(`増やせるまとまりの中に表は置けません（${where(line)}）`);
      const header = splitTableRow(line) ?? [];
      const separator = (lines[i + 1] ?? "").trim();
      const sepCells = splitTableRow(separator);
      if (!sepCells || !isAlignRow(sepCells) || sepCells.length !== header.length) {
        throw new TemplateShapeError(`表の見出し行のすぐ下に区切り行がありません（${where(line)}）`);
      }
      const seed: string[][] = [];
      i += 2;
      while (i < lines.length && isTableLine(lines[i])) {
        const cells = splitTableRow(lines[i]) ?? [];
        if (cells.length !== header.length) throw new TemplateShapeError(`表の列の数がそろっていません（${where(lines[i].trim())}）`);
        seed.push(cells);
        i++;
      }
      parts.push({ kind: "table", key: keyOf(parts.length), header, separator, seed });
    } else {
      if (opts.repeat) throw new TemplateShapeError(`増やせるまとまりの中に決まった文は置けません（${where(line)}）`);
      parts.push({ kind: "fixed", line });
      i++;
    }
  }
  if (parts.length === 0 && opts.defaultText) parts.push({ kind: "text", key: keyOf(0), hint: null });
  return parts;
}

interface RawBlock {
  heading: string;
  lines: string[];
}
interface RawSection extends RawBlock {
  subs: RawBlock[];
}

/** ひな形を読む。読めない形なら TemplateShapeError（設計書 §4） */
export function parseTemplate(template: string): TemplateShape {
  const lines = template.replace(/\r\n?/g, "\n").split("\n");
  let title: string | null = null;
  const rootLines: string[] = [];
  const sections: RawSection[] = [];
  for (const line of lines) {
    const h = line.match(HEADING);
    if (!h) {
      if (title === null) {
        if (line.trim() !== "") throw new TemplateShapeError("ひな形のいちばん上は「# 題」にしてください");
        continue;
      }
      const sec = sections.at(-1);
      const target = sec ? (sec.subs.at(-1) ?? sec) : null;
      (target ? target.lines : rootLines).push(line);
      continue;
    }
    const level = h[1].length;
    const text = (h[2] ?? "").trim();
    if (level >= 4) throw new TemplateShapeError(`「${h[1]}」のような小さい見出しは使えません（${text}）`);
    if (level === 1) {
      if (title !== null) throw new TemplateShapeError(`「# 」の見出しは1つだけにしてください（${text}）`);
      title = text;
    } else if (title === null) {
      throw new TemplateShapeError("ひな形のいちばん上は「# 題」にしてください");
    } else if (level === 2) {
      sections.push({ heading: text, lines: [], subs: [] });
    } else {
      const sec = sections.at(-1);
      if (!sec) throw new TemplateShapeError(`「### ${text}」の前に「## 」の見出しがありません`);
      sec.subs.push({ heading: text, lines: [] });
    }
  }
  if (title === null) throw new TemplateShapeError("ひな形のいちばん上は「# 題」にしてください");

  const root: Container = {
    key: "root",
    heading: title,
    parts: parseParts(rootLines, (i) => `root.p${i}`, { defaultText: false, repeat: false }),
  };

  const shaped: Section[] = sections.map((sec, si) => {
    const key = `s${si}`;
    const hasSubs = sec.subs.length > 0;
    const parts = parseParts(sec.lines, (i) => `${key}.p${i}`, { defaultText: !hasSubs, repeat: false });
    const repeatSubs = sec.subs.filter((s) => WHOLE_PAREN.test(s.heading));
    if (repeatSubs.length > 0 && repeatSubs.length !== sec.subs.length) {
      throw new TemplateShapeError(`「## ${sec.heading}」に、固定の小見出しと増やせるまとまりが混ざっています`);
    }
    let repeat: RepeatGroup | null = null;
    let subsections: Container[] = [];
    if (repeatSubs.length > 0) {
      const first = repeatSubs[0];
      repeat = {
        key: `${key}.r`,
        placeholder: placeholderOf(first.heading),
        nameLabel: nameLabelOf(first.heading),
        minEntries: repeatSubs.length,
        parts: parseParts(first.lines, (i) => `p${i}`, { defaultText: true, repeat: true }),
      };
    } else {
      subsections = sec.subs.map((sub, ui) => ({
        key: `${key}.u${ui}`,
        heading: sub.heading,
        parts: parseParts(sub.lines, (i) => `${key}.u${ui}.p${i}`, { defaultText: true, repeat: false }),
      }));
    }
    return {
      key,
      heading: sec.heading,
      headingPieces: sec.heading.includes(BLANK) ? sec.heading.split(BLANK) : null,
      parts,
      subsections,
      repeat,
    };
  });

  return { title, root, sections: shaped };
}
