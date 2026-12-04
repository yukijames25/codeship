"use client";

import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { dracula } from "@uiw/codemirror-theme-dracula";
import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { useMemo } from "react";

export type EditorLanguage = "html" | "css" | "js";

const LANGUAGE = { html, css, js: javascript } as const;

/** CodeMirror のエディタ。workspace.tsx から `ssr: false` で読み込む（ブラウザだけで動かす）。 */
export default function CodeEditor({
  language,
  label,
  value,
  onChange,
  height = "24rem",
}: {
  language: EditorLanguage;
  label: string;
  value: string;
  onChange: (value: string) => void;
  height?: string;
}) {
  const extensions = useMemo(
    () => [LANGUAGE[language](), EditorView.contentAttributes.of({ "aria-label": label })],
    [language, label],
  );
  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      extensions={extensions}
      theme={dracula}
      height={height}
      className="text-sm"
    />
  );
}
