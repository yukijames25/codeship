import { parse as parseHtml, type HTMLElement as HtmlElement } from "node-html-parser";
import postcss from "postcss";
import * as acorn from "acorn";
import { parseTryBlock, isTryLang } from "../../src/lib/content/try-block";
import type { CourseItem } from "../../src/lib/course";
import type { SimContent } from "./content";
import { undoInjections, type InjectedMistake } from "./inject";

export interface Constructs {
  tags: string[];
  cssProps: string[];
  js: string[];
}

export interface OffSyllabus extends Constructs {
  unparsed: ("html" | "css" | "js")[];
  /** 道具が入れたまちがいで読めなかったファイル。学習者のものとして数えない。古い記録には無い */
  unparsedInjected?: ("html" | "css" | "js")[];
}

type Kind = "html" | "css" | "js";
interface Sets {
  tags: Set<string>;
  cssProps: Set<string>;
  js: Set<string>;
}

function emptySets(): Sets {
  return { tags: new Set(), cssProps: new Set(), js: new Set() };
}
function toConstructs(s: Sets): Constructs {
  return { tags: [...s.tags].sort(), cssProps: [...s.cssProps].sort(), js: [...s.js].sort() };
}
function addAll(into: Sets, from: Sets): void {
  for (const k of ["tags", "cssProps", "js"] as const) for (const v of from[k]) into[k].add(v);
}

function cssInto(out: Sets, code: string): boolean {
  try {
    postcss.parse(code).walkDecls((d) => {
      out.cssProps.add(d.prop.toLowerCase());
    });
    return false;
  } catch {
    for (const m of code.matchAll(/([a-z-]+)\s*:/gi)) out.cssProps.add(m[1].toLowerCase());
    return true;
  }
}

function htmlInto(out: Sets, code: string): boolean {
  const root = parseHtml(code, { blockTextElements: { script: true, style: true, noscript: true, pre: true } });
  let unparsed = false;
  const visit = (el: HtmlElement) => {
    if (el.tagName) {
      const tag = el.tagName.toLowerCase();
      out.tags.add(tag);
      if (tag === "style" && cssInto(out, el.rawText)) unparsed = true;
      if (tag === "script" && jsInto(out, el.rawText)) unparsed = true;
      for (const [name, value] of Object.entries(el.attributes)) {
        if (name.toLowerCase().startsWith("on") && jsInto(out, value)) unparsed = true;
      }
    }
    for (const c of el.childNodes) if ("tagName" in c) visit(c as HtmlElement);
  };
  visit(root);
  return unparsed;
}

type AstNode = { type: string; [key: string]: unknown };

function dotted(node: AstNode | null | undefined): string | null {
  if (!node) return null;
  if (node.type === "Identifier") return node.name as string;
  if (node.type === "ThisExpression") return "this";
  if (node.type === "MemberExpression" && !node.computed) {
    const obj = dotted(node.object as AstNode);
    const prop = node.property as AstNode;
    return obj !== null && prop.type === "Identifier" ? `${obj}.${prop.name as string}` : null;
  }
  return null;
}

function walkJs(node: AstNode, out: Set<string>, calleeOf: Set<AstNode>): void {
  out.add(node.type);
  switch (node.type) {
    case "VariableDeclaration":
      out.add(`VariableDeclaration:${node.kind as string}`);
      break;
    case "BinaryExpression":
    case "LogicalExpression":
    case "AssignmentExpression":
    case "UpdateExpression":
    case "UnaryExpression":
      out.add(`${node.type}:${node.operator as string}`);
      break;
    case "CallExpression": {
      const callee = node.callee as AstNode;
      const name = dotted(callee);
      if (name !== null) out.add(`call:${name}`);
      calleeOf.add(callee);
      break;
    }
    case "MemberExpression": {
      const prop = node.property as AstNode;
      if (!node.computed && prop.type === "Identifier" && !calleeOf.has(node)) out.add(`prop:${prop.name as string}`);
      break;
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "type") continue;
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child && typeof child === "object" && typeof (child as AstNode).type === "string") {
        walkJs(child as AstNode, out, calleeOf);
      }
    }
  }
}

function jsInto(out: Sets, code: string): boolean {
  for (const sourceType of ["script", "module"] as const) {
    let ast: AstNode;
    try {
      ast = acorn.parse(code, { ecmaVersion: "latest", sourceType }) as unknown as AstNode;
    } catch {
      continue;
    }
    walkJs(ast, out.js, new Set());
    return false;
  }
  return true;
}

function extractInto(out: Sets, kind: Kind, code: string): boolean {
  return kind === "html" ? htmlInto(out, code) : kind === "css" ? cssInto(out, code) : jsInto(out, code);
}

export function extractFromCode(kind: Kind, code: string): { constructs: Constructs; unparsed: boolean } {
  const sets = emptySets();
  const unparsed = extractInto(sets, kind, code);
  return { constructs: toConstructs(sets), unparsed };
}

const FENCE = /^```([\w-]*)[^\n]*\n([\s\S]*?)^```[ \t]*$/gm;
const INLINE = /`([^`\n]+)`/g;

/** 本文（解説・課題文）の中のコードブロックとインラインコードから書き方を集める */
function markdownInto(out: Sets, md: string): void {
  for (const m of md.matchAll(FENCE)) {
    const lang = m[1];
    const code = m[2].replace(/\n$/, "");
    if (isTryLang(lang)) {
      try {
        const files = parseTryBlock(lang, code);
        for (const k of ["html", "css", "js"] as const) if (files[k] !== "") extractInto(out, k, files[k]);
      } catch {
        // 書き方が間違っている try ブロックは、教材の読み込みの時点で止まる
      }
    } else if (lang === "html") extractInto(out, "html", code);
    else if (lang === "css") extractInto(out, "css", code);
    else if (lang === "js" || lang === "javascript") extractInto(out, "js", code);
    else if (lang === "") for (const k of ["html", "css", "js"] as const) extractInto(out, k, code);
  }
  const rest = md.replace(FENCE, "");
  for (const m of rest.matchAll(INLINE)) {
    const code = m[1];
    for (const k of ["html", "css", "js"] as const) extractInto(out, k, code);
    for (const t of code.matchAll(/<\/?([a-z][a-z0-9]*)/gi)) out.tags.add(t[1].toLowerCase());
    if (/^[a-z]+(-[a-z]+)*$/.test(code)) out.cssProps.add(code);
  }
}

function itemSets(item: CourseItem): Sets {
  const out = emptySets();
  if (item.kind === "lesson") {
    markdownInto(out, item.lesson.body);
  } else {
    const a = item.assignment;
    markdownInto(out, a.statement);
    for (const k of ["html", "css", "js"] as const) extractInto(out, k, a.starter[k]);
  }
  return out;
}

export function extractFromItem(item: CourseItem): Constructs {
  return toConstructs(itemSets(item));
}

/** 各項目（解説・課題）の id → そこまでに出てきた書き方の合計（その項目を含む） */
export function buildSyllabus(content: SimContent): Map<string, Constructs> {
  const result = new Map<string, Constructs>();
  const total = emptySets();
  for (const item of content.course.flatMap((d) => d.items)) {
    addAll(total, itemSets(item));
    result.set(item.kind === "lesson" ? item.lesson.id : item.assignment.id, toConstructs(total));
  }
  return result;
}

/** 提出物の書き方のうち、その課題までの解説に出てきていないもの */
export function checkOffSyllabus(
  syllabus: Map<string, Constructs>,
  assignmentId: string,
  files: { html: string; css: string; js: string },
): OffSyllabus {
  const known = syllabus.get(assignmentId);
  if (!known) throw new Error(`教材に「${assignmentId}」がありません`);
  const used = emptySets();
  const unparsed: Kind[] = [];
  for (const k of ["html", "css", "js"] as const) {
    if (extractInto(used, k, files[k])) unparsed.push(k);
  }
  const minus = (have: Set<string>, ok: string[]) => [...have].filter((v) => !ok.includes(v)).sort();
  return {
    tags: minus(used.tags, known.tags),
    cssProps: minus(used.cssProps, known.cssProps),
    js: minus(used.js, known.js),
    unparsed,
  };
}

/**
 * unparsed のうち、道具が入れたまちがいを戻せば読めるファイルを、unparsedInjected に移す。
 * 戻しても読めなければ、学習者が自分で壊したので unparsed に残す。
 */
export function separateInjectedUnparsed(
  off: OffSyllabus,
  files: { html: string; css: string; js: string },
  injected: InjectedMistake[],
): OffSyllabus {
  const unparsed: Kind[] = [];
  const unparsedInjected: Kind[] = [];
  for (const k of off.unparsed) {
    const mine = injected.filter((m) => m.file === k);
    const readable = mine.length > 0 && !extractFromCode(k, undoInjections(files[k], k, mine)).unparsed;
    (readable ? unparsedInjected : unparsed).push(k);
  }
  return { ...off, unparsed, unparsedInjected };
}
