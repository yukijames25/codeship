import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import { isTryLang, parseTryBlock } from "@/lib/content/try-block";
import { TryExample } from "./try-example";

// 解説の Markdown 用。生の HTML は描画しない（react-markdown の既定どおりエスケープ。rehype-raw は使わない）
const markdownClass =
  "space-y-3 [&_code]:rounded [&_code]:bg-gray-100 [&_code]:px-1 [&_code]:font-mono [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:overflow-auto [&_pre]:rounded [&_pre]:bg-gray-100 [&_pre]:p-2 [&_ul]:list-disc [&_ul]:pl-6 [&_a]:underline [&_pre_code]:bg-transparent [&_pre_code]:p-0";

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
            return <pre>{children as ReactNode}</pre>;
          },
        }}
      >
        {body}
      </ReactMarkdown>
    </div>
  );
}
