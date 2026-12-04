import { parse, type HTMLElement as HtmlElement, type Node as HtmlNode } from "node-html-parser";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { renderToStaticMarkup } from "react-dom/server";
import { isTryLang, parseTryBlock, type TryFiles } from "../../src/lib/content/try-block";
import type { Lesson } from "../../src/lib/content/lesson";
import { nextAfterLesson, nextLinkFor } from "../../src/lib/course";
import { dayHeading } from "../../src/lib/screen-text";
import type { SimContent } from "./content";

const CODE_START = "----- コードここから -----";
const CODE_END = "----- コードここまで -----";

/** コードを「ここから／ここまで」の線で囲む（空白や行の区切りが見えるように） */
export function codeFrame(code: string): string {
  return [CODE_START, code, CODE_END].join("\n");
}

/** src/app/lessons/_components/lesson-markdown.tsx の isValidatedFence と同じ規則 */
function isValidatedFence(body: string, offset: number | undefined, lang: string): boolean {
  if (offset === undefined) return false;
  if (offset > 0 && body[offset - 1] !== "\n") return false;
  const head = /^```([\w-]*)/.exec(body.slice(offset, offset + 3 + lang.length + 1));
  return head !== null && head[1] === lang;
}

interface Rendered {
  /** 一番上の段の要素（見出し・段落・コード など） */
  nodes: HtmlNode[];
  examples: TryFiles[];
  /** 要素の並びを、画面と同じ言葉づかいのかたまりにする */
  blocks: (nodes: HtmlNode[]) => string[];
}

function renderMarkdown(md: string, lessonId: string | undefined): Rendered {
  const examples: TryFiles[] = [];
  const html = renderToStaticMarkup(
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        pre({ node }) {
          const code = node?.children[0];
          if (code?.type !== "element" || code.tagName !== "code") return <pre />;
          const className = code.properties?.className;
          const cls = Array.isArray(className) ? String(className[0] ?? "") : "";
          const lang = cls.startsWith("language-") ? cls.slice("language-".length) : "";
          const text = code.children.map((c) => (c.type === "text" ? c.value : "")).join("");
          if (isTryLang(lang) && isValidatedFence(md, code.position?.start.offset, lang)) {
            try {
              const files = parseTryBlock(lang, text.replace(/\n$/, ""));
              examples.push(files);
              if (lessonId !== undefined) return <div data-try={examples.length} />;
            } catch {
              // 書き方が間違っている例は、画面と同じようにふつうのコードとして出す
            }
          }
          return <pre>{text}</pre>;
        },
      }}
    >
      {md}
    </ReactMarkdown>,
  );
  const tryAt = (n: string) => tryExample(lessonId ?? "", Number(n), examples[Number(n) - 1]);
  return { nodes: parse(html).childNodes, examples, blocks: (nodes) => blocksOf(nodes, tryAt) };
}

const TAB_LABELS: [keyof TryFiles, string][] = [
  ["html", "HTML タブ:"],
  ["css", "CSS タブ:"],
  ["js", "JS タブ:"],
];

function tryExample(lessonId: string, n: number, files: TryFiles): string {
  const lines = [`【動かしてみる ${n}】（sim try ${lessonId} ${n}）`];
  for (const [key, label] of TAB_LABELS) {
    if (files[key].trim() === "") continue;
    lines.push(label, codeFrame(files[key]));
  }
  return lines.join("\n");
}

const isElement = (n: HtmlNode): n is HtmlElement => n.nodeType === 1;

function inlineText(nodes: HtmlNode[]): string {
  return nodes
    .map((n) => (isElement(n) ? (n.tagName === "BR" ? "\n" : inlineText(n.childNodes)) : n.text))
    .join("");
}

function listText(el: HtmlElement, depth: number): string {
  const ordered = el.tagName === "OL";
  const pad = "  ".repeat(depth);
  const out: string[] = [];
  let i = 0;
  for (const li of el.childNodes.filter(isElement)) {
    if (li.tagName !== "LI") continue;
    i += 1;
    const marker = ordered ? `${i}. ` : "・";
    const inline = li.childNodes.filter((c) => !(isElement(c) && (c.tagName === "UL" || c.tagName === "OL")));
    const nested = li.childNodes.filter(isElement).filter((c) => c.tagName === "UL" || c.tagName === "OL");
    out.push(pad + marker + inlineText(inline).trim().replace(/\n+/g, " "));
    for (const n of nested) out.push(listText(n, depth + 1));
  }
  return out.join("\n");
}

function tableText(el: HtmlElement): string {
  return el
    .querySelectorAll("tr")
    .map((tr) =>
      tr
        .childNodes.filter(isElement)
        .map((c) => inlineText(c.childNodes).trim().replace(/\s*\n\s*/g, " "))
        .join(" | "),
    )
    .join("\n");
}

function blocksOf(nodes: HtmlNode[], tryAt: (n: string) => string): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (!isElement(n)) {
      if (n.text.trim() !== "") out.push(n.text.trim());
      continue;
    }
    const tag = n.tagName;
    if (tag === "H1" || tag === "H2") out.push(`■ ${inlineText(n.childNodes).trim()}`);
    else if (/^H[3-6]$/.test(tag)) out.push(`□ ${inlineText(n.childNodes).trim()}`);
    else if (tag === "UL" || tag === "OL") out.push(listText(n, 0));
    else if (tag === "TABLE") out.push(tableText(n));
    else if (tag === "PRE") out.push(codeFrame(n.text.replace(/\n$/, "")));
    else if (tag === "DIV" && n.getAttribute("data-try") !== undefined) out.push(tryAt(n.getAttribute("data-try")!));
    else if (tag === "BLOCKQUOTE") out.push(...blocksOf(n.childNodes, tryAt));
    else if (tag === "HR") out.push("----");
    else out.push(inlineText(n.childNodes).trim());
  }
  return out.filter((b) => b !== "");
}

/** Markdown を、画面と同じ言葉づかいの文字にする。lessonId があれば try の囲みは番号つきの例になる */
export function markdownToText(md: string, opts?: { lessonId?: string }): string {
  const r = renderMarkdown(md, opts?.lessonId);
  return r.blocks(r.nodes).join("\n\n");
}

/** 本文の中の、動かせる例（検証される try の囲み）を本文の順に返す。N 番目の例は [N-1] */
export function extractTryExamples(body: string): TryFiles[] {
  return renderMarkdown(body, undefined).examples;
}

/** 画面の一番下の「次へ」を、sim の命令にした行 */
function nextLine(lesson: Lesson, content: SimContent): string {
  const next = nextLinkFor(nextAfterLesson(content.course, lesson.id));
  const nextCommand = next.href.startsWith("/lessons/")
    ? `sim lesson ${next.href.slice("/lessons/".length)}`
    : next.href.startsWith("/assignments/")
      ? `sim assignment ${next.href.slice("/assignments/".length)}`
      : "sim course";
  return `${next.label}  → ${nextCommand}`;
}

/** 全文（監督・メンターが sim lesson <id> all で読む） */
export function formatLesson(lesson: Lesson, content: SimContent): string {
  return [
    dayHeading(lesson.day, "lesson"),
    lesson.title,
    "",
    markdownToText(lesson.body, { lessonId: lesson.id }),
    "",
    nextLine(lesson, content),
    "",
  ].join("\n");
}

export interface LessonSection {
  /** ## の見出し */
  heading: string;
  /** 見出しから次の ## の前まで。全文表示の同じところと同じ文字 */
  text: string;
  /** この節のコードの囲みと「動かしてみる」だけ */
  code: string;
  /** この節にある「動かしてみる」の番号（全文表示と同じ番号） */
  tries: number[];
}

export interface LessonView {
  /** 最初の ## より前の文 */
  intro: string;
  /** 最初の ## より前の、コードの囲みと「動かしてみる」だけ */
  introCode: string;
  sections: LessonSection[];
}

/** 全文を一度だけ描き、一番上の段の ## で分ける（番号は全文と同じになる） */
export function lessonView(lesson: Lesson): LessonView {
  const r = renderMarkdown(lesson.body, lesson.id);
  const groups: HtmlNode[][] = [[]];
  for (const n of r.nodes) {
    if (isElement(n) && n.tagName === "H2") groups.push([]);
    groups[groups.length - 1].push(n);
  }
  const [intro, ...rest] = groups;
  const codeOf = (nodes: HtmlNode[]) => r.blocks(codeNodes(nodes)).join("\n\n");
  return {
    intro: r.blocks(intro).join("\n\n"),
    introCode: codeOf(intro),
    sections: rest.map((nodes) => ({
      heading: inlineText((nodes[0] as HtmlElement).childNodes).trim(),
      text: r.blocks(nodes).join("\n\n"),
      code: codeOf(nodes),
      tries: nodes.flatMap(tryNumbers),
    })),
  };
}

const isTryDiv = (el: HtmlElement) => el.tagName === "DIV" && el.getAttribute("data-try") !== undefined;

/** コードの囲み（pre）と「動かしてみる」（data-try）だけを、出てくる順に */
function codeNodes(nodes: HtmlNode[]): HtmlNode[] {
  return nodes.filter(isElement).flatMap((el) => {
    if (el.tagName === "PRE" || isTryDiv(el)) return [el];
    return codeNodes(el.childNodes);
  });
}

function tryNumbers(n: HtmlNode): number[] {
  if (!isElement(n)) return [];
  if (isTryDiv(n)) return [Number(n.getAttribute("data-try"))];
  return n.childNodes.flatMap(tryNumbers);
}

/**
 * sim lesson <id> の目次。節の番号・見出し・「動かしてみる」の番号。
 * withCode なら、各節のコードも出す（流し読みの人は、見出しとコードを先に見る）。
 */
export function formatLessonToc(lesson: Lesson, content: SimContent, o: { withCode: boolean }): string {
  const view = lessonView(lesson);
  const intro = o.withCode ? view.introCode : view.intro;
  const lines = [dayHeading(lesson.day, "lesson"), lesson.title, ""];
  if (intro !== "") lines.push(intro, "");
  if (view.sections.length === 0) {
    lines.push("この解説に節はありません。", "");
  } else {
    lines.push("■ 目次");
    view.sections.forEach((s, i) => {
      const tries = s.tries.length ? `（動かしてみる ${s.tries.join("・")}）` : "";
      lines.push(`${i + 1}. ${s.heading}${tries}`);
      if (o.withCode && s.code !== "") lines.push(s.code, "");
    });
    if (lines[lines.length - 1] !== "") lines.push("");
    lines.push(`節を読むには: sim lesson ${lesson.id} <節の番号>（はじめは sim lesson ${lesson.id} 1）`, "");
  }
  lines.push(nextLine(lesson, content), "");
  return lines.join("\n");
}

/** sim lesson <id> <n>。n は 1 から。範囲は呼ぶ側で確かめる */
export function formatLessonSection(lesson: Lesson, content: SimContent, n: number): string {
  const view = lessonView(lesson);
  const section = view.sections[n - 1];
  const next =
    n < view.sections.length ? `次の節  → sim lesson ${lesson.id} ${n + 1}` : nextLine(lesson, content);
  return [
    dayHeading(lesson.day, "lesson"),
    `${lesson.title}（節 ${n} / ${view.sections.length}）`,
    "",
    section.text,
    "",
    `目次  → sim lesson ${lesson.id}`,
    next,
    "",
  ].join("\n");
}
