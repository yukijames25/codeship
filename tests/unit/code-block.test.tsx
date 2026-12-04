import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodeBlock } from "@/app/_components/code-block";

const render = (lang: string | undefined, code: string) => renderToStaticMarkup(<CodeBlock lang={lang} code={code} />);

describe("CodeBlock", () => {
  it("html のタグ名をピンクにする", () => {
    expect(render("html", "<h1>Hi</h1>")).toMatch(/<span style="color:#ff79c6">h1<\/span>/);
  });

  it("css のプロパティ名をシアンにする", () => {
    expect(render("css", "p { color: red; }")).toMatch(/<span style="color:#8be9fd">color<\/span>/);
  });

  it("js の文字列を黄色、コメントを斜体の灰青にする", () => {
    const out = render("js", 'const a = "x"; // memo');
    expect(out).toContain("color:#f1fa8c");
    expect(out).toContain("color:#9eaadc;font-style:italic");
  });

  it("知らない言語は色なしで、同じ暗いボックスに出す", () => {
    const out = render("python", "print(1)");
    expect(out).toContain("background:#282a36");
    expect(out).not.toContain("<span");
    expect(out).toContain("print(1)");
  });

  it("<script> はエスケープされ、生の HTML にならない", () => {
    for (const lang of ["html", "js", undefined]) {
      const out = render(lang, "<script>alert(1)</script>");
      expect(out).not.toContain("<script>");
    }
    expect(render("html", "<script>alert(1)</script>")).toContain("&lt;");
  });
});
