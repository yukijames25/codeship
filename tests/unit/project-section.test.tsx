import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProjectSection } from "@/app/mentor/learners/[id]/project-section";

const versions = [
  { id: "v2", note: "ボタンを直した", created_at: "2026-12-03T00:00:00Z" },
  { id: "v1", note: "最初の版", created_at: "2026-12-01T00:00:00Z" },
];

describe("ProjectSection", () => {
  it("プロジェクトが無ければ、無いと書く", () => {
    const html = renderToStaticMarkup(
      <ProjectSection project={null} versions={[]} latestFiles={null} publishedUrl={null} />,
    );
    expect(html).toContain("まだプロジェクトはありません");
  });

  it("公開 URL・版の数・ひとこと・ファイルを文字のまま出す", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "わたしのアプリ" }}
        versions={versions}
        latestFiles={{ "index.html": "<script>alert(1)</script>", "style.css": "a{}" }}
        publishedUrl="https://pub.example/p/abc/"
      />,
    );
    expect(html).toContain("https://pub.example/p/abc/");
    expect(html).toContain("2版");
    expect(html).toContain("ボタンを直した");
    expect(html).toContain("最初の版");
    expect(html).toContain("index.html");
    expect(html).toContain("style.css");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<iframe");
    expect(html).toContain("whitespace-pre-wrap");
  });

  it("公開していなければ、そう書く。版がまだ無い場合も崩れない", () => {
    const html = renderToStaticMarkup(
      <ProjectSection project={{ name: "x" }} versions={[]} latestFiles={null} publishedUrl={null} />,
    );
    expect(html).toContain("公開していません");
    expect(html).toContain("まだ版がありません");
  });
});
