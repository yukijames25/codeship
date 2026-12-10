"use client";

import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { draculaInit } from "@uiw/codemirror-theme-dracula";
import { tags as t } from "@lezer/highlight";
import CodeMirror, { EditorView, type Extension } from "@uiw/react-codemirror";
import { useMemo, useSyncExternalStore } from "react";
import { COMMENT_COLOR } from "./code-colors";

export type EditorLanguage = "html" | "css" | "js";

const LANGUAGE = { html, css, js: javascript } as const;

// Dracula のまま、コメントの色だけ読みやすくする（code-colors.ts）。後から足したスタイルが優先される
const dracula = draculaInit({
  styles: [{ tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: COMMENT_COLOR, fontStyle: "italic" }],
});

// 狭い画面（スマホ・タブレット縦）。project-editor.tsx の lg の切りかえと同じ境目
const NARROW_QUERY = "(max-width: 1023px)";

function subscribeNarrow(onChange: () => void) {
  const mq = window.matchMedia(NARROW_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

// basicSetup は毎回同じオブジェクトを渡す（新しいオブジェクトだとエディタの設定が入力のたびに作り直される）
const SETUP_WIDE = { foldGutter: true } as const;
const SETUP_NARROW = { foldGutter: false } as const;

/** 狭い画面では長い行を折り返す（横にスクロールしなくても読めるように）。PC では行の形をそのまま見せる */
export function editorExtensions(language: EditorLanguage, label: string, wrap: boolean): Extension[] {
  const extensions = [LANGUAGE[language](), EditorView.contentAttributes.of({ "aria-label": label })];
  if (wrap) extensions.push(EditorView.lineWrapping);
  return extensions;
}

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
  const narrow = useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  );
  const extensions = useMemo(() => editorExtensions(language, label, narrow), [language, label, narrow]);
  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      extensions={extensions}
      basicSetup={narrow ? SETUP_NARROW : SETUP_WIDE}
      theme={dracula}
      height={height}
      className="text-sm"
    />
  );
}
