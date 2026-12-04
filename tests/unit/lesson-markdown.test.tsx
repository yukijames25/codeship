import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LessonMarkdown } from "@/app/lessons/_components/lesson-markdown";

const render = (body: string) => renderToStaticMarkup(<LessonMarkdown body={body} />);
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe("LessonMarkdown", () => {
  it("try 系のコードブロックを動かせる例にする", () => {
    for (const lang of ["try", "try-html", "try-css", "try-js"]) {
      const body = lang === "try" ? "```try\n--- js\nconsole.log(1)\n```" : `\`\`\`${lang}\nconsole.log(1)\n\`\`\``;
      expect(render(body), lang).toContain("data-try-example");
    }
  });

  it("ふつうのコードブロックは pre/code のまま", () => {
    const html = render("```js\nconsole.log(1)\n```");
    expect(html).toContain("<pre><code");
    expect(html).not.toContain("data-try-example");
  });

  it("検証と違う書き方（4つのバッククォート・チルダ・字下げ）は動かせる例にしない", () => {
    expect(render("````try-js\nconsole.log(1)\n````")).not.toContain("data-try-example");
    expect(render("~~~try-js\nconsole.log(1)\n~~~")).not.toContain("data-try-example");
    expect(render("  ```try-js\n  console.log(1)\n  ```")).not.toContain("data-try-example");
  });

  it("書き方が間違った try ブロックは普通のコードとして出す", () => {
    const html = render("```try\n文字\n--- js\nx\n```");
    expect(html).not.toContain("data-try-example");
    expect(html).toContain("<pre>");
  });

  it("生の HTML は文字として出し、要素にしない", () => {
    const html = render("<script>alert(1)</script> と <h1>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<h1");
    expect(html).toContain("&lt;script&gt;");
  });

  it("コードブロックの中の <h1> も文字のまま", () => {
    const html = render("```html\n<h1>やあ</h1>\n```");
    expect(html).toContain("&lt;h1&gt;");
    expect(count(html, "<h1")).toBe(0);
  });
});
