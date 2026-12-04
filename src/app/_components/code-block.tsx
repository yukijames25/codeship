import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import type { Parser } from "@lezer/common";
import { highlightCode, tagHighlighter, tags as t } from "@lezer/highlight";
import type { CSSProperties, ReactNode } from "react";
import { COMMENT_COLOR } from "./code-colors";

// Dracula のパレット（VSCode の Dracula テーマと同じ色）。コメントだけは読みやすい色にしている（code-colors.ts）

const C = {
  background: "#282a36",
  foreground: "#f8f8f2",
  comment: COMMENT_COLOR,
  cyan: "#8be9fd",
  green: "#50fa7b",
  orange: "#ffb86c",
  pink: "#ff79c6",
  purple: "#bd93f9",
  red: "#ff5555",
  yellow: "#f1fa8c",
} as const;

const TOKEN_STYLE: Record<string, CSSProperties> = {
  comment: { color: C.comment, fontStyle: "italic" },
  keyword: { color: C.pink },
  tag: { color: C.pink },
  string: { color: C.yellow },
  attr: { color: C.green },
  prop: { color: C.cyan },
  num: { color: C.purple },
  fn: { color: C.green },
  type: { color: C.cyan, fontStyle: "italic" },
  param: { color: C.orange, fontStyle: "italic" },
  meta: { color: C.cyan },
  invalid: { color: C.red },
};

// lezer のタグ → 上の TOKEN_STYLE のキー
const highlighter = tagHighlighter([
  { tag: [t.comment, t.docComment], class: "comment" },
  { tag: [t.keyword, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operator], class: "keyword" },
  { tag: [t.tagName, t.standard(t.tagName)], class: "tag" },
  { tag: [t.string, t.special(t.string), t.regexp, t.attributeValue], class: "string" },
  { tag: [t.attributeName], class: "attr" },
  { tag: [t.propertyName], class: "prop" },
  { tag: [t.number, t.bool, t.null, t.atom, t.color, t.unit], class: "num" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.className], class: "fn" },
  { tag: [t.typeName, t.namespace], class: "type" },
  { tag: [t.local(t.variableName)], class: "param" },
  { tag: [t.labelName, t.processingInstruction, t.documentMeta, t.meta], class: "meta" },
  { tag: [t.invalid], class: "invalid" },
]);

function parserFor(lang: string): Parser | null {
  switch (lang) {
    case "html":
      return html().language.parser;
    case "css":
      return css().language.parser;
    case "js":
    case "javascript":
      return javascript().language.parser;
    default:
      return null;
  }
}

const boxStyle: CSSProperties = { background: C.background, color: C.foreground };

/**
 * 色付きのコードブロック（サーバーでも動く。raw HTML は使わず、span を React 要素として組み立てる）。
 * 知らない言語・言語なしは、色なしの同じ暗いボックスで出す。
 */
export function CodeBlock({ lang, code }: { lang?: string; code: string }) {
  const text = code.replace(/\n$/, "");
  const parser = parserFor(lang ?? "");
  const nodes: ReactNode[] = [];
  if (parser) {
    let pending = "";
    let key = 0;
    const flush = () => {
      if (pending) nodes.push(pending);
      pending = "";
    };
    highlightCode(
      text,
      parser.parse(text),
      highlighter,
      (chunk, cls) => {
        const style = cls ? TOKEN_STYLE[cls] : undefined;
        if (!style) {
          pending += chunk;
          return;
        }
        flush();
        nodes.push(
          <span key={key++} style={style}>
            {chunk}
          </span>,
        );
      },
      () => {
        pending += "\n";
      },
    );
    flush();
  } else {
    nodes.push(text);
  }
  return (
    <pre style={boxStyle} className="overflow-auto rounded border border-line p-4 text-sm leading-relaxed">
      <code className={lang ? `language-${lang}` : undefined} style={{ background: "transparent", padding: 0 }}>
        {nodes}
      </code>
    </pre>
  );
}
