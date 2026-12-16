import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CHANGE_LATER_POINTS,
  ChangeLaterGuide,
  ChangedBeforeNotice,
} from "@/app/development/[phase]/change-notes";
import type { PhaseId } from "@/lib/content/phase";

const titles: Record<PhaseId, string> = {
  plan: "企画",
  requirements: "要件定義",
  design: "設計",
  tasks: "タスク分解",
  retro: "振り返り",
};
const titleOf = (id: PhaseId) => titles[id];

describe("ChangeLaterGuide", () => {
  it("見出しと、直し方・後ろの見直し・メンターへの相談の3点を出す", () => {
    const html = renderToStaticMarkup(<ChangeLaterGuide />);
    expect(html).toContain("あとから変えたくなったら");
    for (const p of CHANGE_LATER_POINTS) expect(html).toContain(p);
    expect(html).toContain("前の版とレビューは消えずに残ります");
    expect(html).toContain("メンターに相談");
  });
});

describe("ChangedBeforeNotice", () => {
  it("直された段階が無ければ何も出さない", () => {
    expect(renderToStaticMarkup(<ChangedBeforeNotice changed={[]} currentTitle="設計" titleOf={titleOf} />)).toBe("");
  });

  it("直された段階の名前と、それぞれへのリンクを出す", () => {
    const html = renderToStaticMarkup(
      <ChangedBeforeNotice changed={["plan", "design"]} currentTitle="タスク分解" titleOf={titleOf} />,
    ).replaceAll("<!-- -->", "");
    expect(html).toContain("企画・設計を、このタスク分解を保存したあとに直しました。合わせて直すところがないか見直しましょう");
    expect(html).toContain('href="/development/plan"');
    expect(html).toContain('href="/development/design"');
    expect(html).toContain("企画を見る");
  });
});
