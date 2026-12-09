import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DevelopmentHome } from "@/app/development-home";
import { phaseStatusLabel, type PhaseStatus } from "@/lib/development";

const base: PhaseStatus = {
  phase: "plan",
  versions: 0,
  latest: null,
  latestReview: null,
  reviewed: false,
  unlocked: true,
};

const phases = [
  { id: "plan", title: "企画", label: "レビュー済み" },
  { id: "requirements", title: "要件定義", label: "保存済み" },
  { id: "design", title: "設計", label: "未着手" },
  { id: "tasks", title: "タスク分解", label: "未着手" },
] as const;

describe("phaseStatusLabel", () => {
  it("未着手 / 保存済み / レビュー済み を返す", () => {
    expect(phaseStatusLabel(base)).toBe("未着手");
    expect(phaseStatusLabel({ ...base, versions: 2 })).toBe("保存済み");
    expect(phaseStatusLabel({ ...base, versions: 2, reviewed: true })).toBe("レビュー済み");
  });
});

describe("DevelopmentHome", () => {
  it("次のフェーズへのリンク・残り日数・4フェーズの状態を出す", () => {
    const html = renderToStaticMarkup(
      <DevelopmentHome next={{ id: "requirements", title: "要件定義" }} remaining="残り 30 日" phases={[...phases]} />,
    );
    expect(html).toContain("開発期");
    expect(html).toMatch(/href="\/development\/requirements"[^>]*>次は要件定義</);
    expect(html).toContain("残り 30 日");
    for (const p of phases) {
      expect(html).toContain(`href="/development/${p.id}"`);
      expect(html).toContain(p.label);
    }
    expect(html).not.toContain("実装へ");
    expect(html).not.toContain("振り返りを書く");
  });

  it("全部済めば（タスク分解のレビューを受けたら）、実装へのリンクを出す", () => {
    const html = renderToStaticMarkup(<DevelopmentHome next={null} remaining="未設定" phases={[...phases]} />);
    expect(html).toContain("4つのフェーズのレビューをすべて受けました");
    expect(html).toMatch(/href="\/development\/project"[^>]*>実装へ</);
    expect(html).toMatch(/href="\/development\/retro"[^>]*>振り返りを書く</);
    expect(html.indexOf("実装へ")).toBeLessThan(html.indexOf("振り返りを書く"));
    expect(html).not.toContain("準備中");
    expect(html).not.toContain("次は");
    expect(html).toContain("残り日数: 未設定");
  });
});
