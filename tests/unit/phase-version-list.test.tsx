import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhaseVersionList } from "@/app/development/[phase]/version-list";

// 新しい順（ページと同じ並び）
const versions = [
  { id: "a2", no: 2, body: "新しい本文", created_at: "2026-12-03T00:00:00Z" },
  { id: "a1", no: 1, body: "# 古い本文<script>", created_at: "2026-12-02T00:00:00Z" },
];

describe("PhaseVersionList", () => {
  it("版が無ければまだ保存していません", () => {
    expect(renderToStaticMarkup(<PhaseVersionList versions={[]} />)).toContain("まだ保存していません");
  });

  it("前の版の本文も開いて読める（Markdown として描かず文字のまま）", () => {
    const html = renderToStaticMarkup(<PhaseVersionList versions={versions} />);
    expect(html).toContain("<details");
    expect(html).toContain("新しい本文");
    expect(html).toContain("# 古い本文&lt;script&gt;");
    expect(html).not.toContain("<h1");
    expect(html).toContain("whitespace-pre-wrap");
  });

  it("版ごとに番号・最新の印・レビューから飛べる id がある", () => {
    const html = renderToStaticMarkup(<PhaseVersionList versions={versions} />);
    expect(html).toContain("版 2");
    expect(html).toContain("版 1");
    expect(html).toContain('id="version-a1"');
    expect(html).toContain('id="version-a2"');
    // 最新の印は1つだけ
    expect(html.split("最新").length - 1).toBe(1);
  });
});
