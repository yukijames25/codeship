import { EditorView } from "@uiw/react-codemirror";
import { describe, expect, it } from "vitest";
import { editorExtensions } from "@/app/_components/code-editor";

describe("CodeEditor の折り返し", () => {
  it("狭い画面では長い行を折り返す", () => {
    expect(editorExtensions("html", "HTML のコード", true)).toContain(EditorView.lineWrapping);
  });

  it("広い画面では行の形をそのまま見せる（折り返さない）", () => {
    expect(editorExtensions("html", "HTML のコード", false)).not.toContain(EditorView.lineWrapping);
  });
});
