import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "@/app/_components/code-block";
import { isTryLang, parseTryBlock } from "@/lib/content/try-block";
import { TryExample } from "./try-example";

// 解説の Markdown 用。生の HTML は描画しない（react-markdown の既定どおりエスケープ。rehype-raw は使わない）
// 表（| a | b |）は remark-gfm で表にする。狭い画面では表だけを横にスクロールさせる
const markdownClass =
  "space-y-3 leading-relaxed [&_code]:rounded [&_:not(pre)>code]:bg-surface-line [&_:not(pre)>code]:text-fg [&_:not(pre)>code]:px-1 [&_code]:font-mono [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_a]:text-link [&_a]:underline [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_th]:border [&_td]:border [&_th]:border-line [&_td]:border-line [&_th]:px-2 [&_td]:px-2 [&_th]:py-1 [&_td]:py-1 [&_th]:bg-surface-raised [&_th]:text-left";

/**
 * content:check（src/lib/content/lesson.ts の checkTryBlocks）が検証する書き方と同じものだけを
 * 「動かせる例」にする: 行の先頭の、ちょうど3つのバッククォートで始まるコードブロック。
 * それ以外（4つ以上・チルダ・字下げ）は検証されないので、ふつうのコードとして出す。
 */
function isValidatedFence(body: string, offset: number | undefined, lang: string): boolean {
  if (offset === undefined) return false;
  if (offset > 0 && body[offset - 1] !== "\n") return false;
  const head = /^```([\w-]*)/.exec(body.slice(offset, offset + 3 + lang.length + 1));
  return head !== null && head[1] === lang;
}

export function LessonMarkdown({ body }: { body: string }) {
  return (
    <div className={markdownClass}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ node, children }) {
            const code = node?.children[0];
            if (code?.type === "element" && code.tagName === "code") {
              const className = code.properties?.className;
              const cls = Array.isArray(className) ? String(className[0] ?? "") : "";
              const lang = cls.startsWith("language-") ? cls.slice("language-".length) : "";
              if (isTryLang(lang) && isValidatedFence(body, code.position?.start.offset, lang)) {
                const text = code.children.map((c) => (c.type === "text" ? c.value : "")).join("");
                try {
                  return <TryExample initial={parseTryBlock(lang, text.replace(/\n$/, ""))} />;
                } catch {
                  // 書き方が間違っている例は content:check で止まるはず。念のため、ふつうのコードとして出す
                }
              }
            }
            if (code?.type === "element" && code.tagName === "code") {
              const className = code.properties?.className;
              const cls = Array.isArray(className) ? String(className[0] ?? "") : "";
              const lang = cls.startsWith("language-") ? cls.slice("language-".length) : "";
              const text = code.children.map((c) => (c.type === "text" ? c.value : "")).join("");
              return <CodeBlock lang={lang} code={text} />;
            }
            return <pre>{children as ReactNode}</pre>;
          },
        }}
      >
        {body}
      </ReactMarkdown>
    </div>
  );
}
