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
  text: string;
  examples: TryFiles[];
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
  const root = parse(html);
  const blocks = blocksOf(root.childNodes, (n) => {
    const files = examples[Number(n) - 1];
    return tryExample(lessonId ?? "", Number(n), files);
  });
  return { text: blocks.join("\n\n"), examples };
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
  return renderMarkdown(md, opts?.lessonId).text;
}

/** 本文の中の、動かせる例（検証される try の囲み）を本文の順に返す。N 番目の例は [N-1] */
export function extractTryExamples(body: string): TryFiles[] {
  return renderMarkdown(body, undefined).examples;
}

export function formatLesson(lesson: Lesson, content: SimContent): string {
  const next = nextLinkFor(nextAfterLesson(content.course, lesson.id));
  const nextCommand = next.href.startsWith("/lessons/")
    ? `sim lesson ${next.href.slice("/lessons/".length)}`
    : next.href.startsWith("/assignments/")
      ? `sim assignment ${next.href.slice("/assignments/".length)}`
      : "sim course";
  return [
    dayHeading(lesson.day, "lesson"),
    lesson.title,
    "",
    markdownToText(lesson.body, { lessonId: lesson.id }),
    "",
    `${next.label}  → ${nextCommand}`,
    "",
  ].join("\n");
}
