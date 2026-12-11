import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LessonMarkdown } from "@/app/lessons/_components/lesson-markdown";
import { loadAllLessons, loadExtraLessons } from "@/lib/content/lesson";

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
    expect(html).toContain("<code");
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
    expect(html).toContain("<pre");
  });

  it("生の HTML は文字として出し、要素にしない", () => {
    const html = render("<script>alert(1)</script> と <h1>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<h1");
    expect(html).toContain("&lt;script&gt;");
  });

  it("コードブロックの中の <h1> も文字のまま", () => {
    const html = render("```html\n<h1>やあ</h1>\n```");
    expect(html).toContain("&lt;");
    expect(count(html, "<h1")).toBe(0);
  });

  it("表（パイプの表）を <table> にする", () => {
    const html = render("| a | b |\n|---|---|\n| 1 | 2 |");
    expect(html).toContain("<table");
    expect(html).toContain("<td>1</td>");
    expect(html).not.toContain("|---|");
  });

  it("実際の解説に、表にならずに残った | の段落がない（発展課題の解説も）", () => {
    const lessons = [...loadAllLessons(), ...loadExtraLessons()];
    expect(lessons.length).toBeGreaterThan(0);
    let tables = 0;
    for (const l of lessons) {
      const html = render(l.body);
      expect(html, l.id).not.toMatch(/<p>\s*\|/);
      tables += count(html, "<table");
    }
    expect(tables).toBeGreaterThan(0);
  });
});
