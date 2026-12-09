import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * 成果物の見出しを、ページの見出し（h1 ポートフォリオ ＞ h2 フェーズ名）の下に入るよう下げる。
 * 振り返りのひな形は「# 振り返り」で始まるので、そのままだと h2 の中に h1 が並んでしまう。
 */
const HEADINGS: Components = {
  h1: ({ children }) => <h3 className="font-bold">{children}</h3>,
  h2: ({ children }) => <h4 className="font-bold">{children}</h4>,
  h3: ({ children }) => <h5 className="font-bold">{children}</h5>,
  h4: ({ children }) => <h6 className="font-bold">{children}</h6>,
  h5: ({ children }) => <h6 className="font-bold">{children}</h6>,
  h6: ({ children }) => <h6 className="font-bold">{children}</h6>,
};

/** ポートフォリオの画面に、成果物の本文を出す。生の HTML は描画しない（react-markdown の既定どおりエスケープ） */
export function ArtifactMarkdown({ body }: { body: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={HEADINGS}>
      {body}
    </ReactMarkdown>
  );
}
