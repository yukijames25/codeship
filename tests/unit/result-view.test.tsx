import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultView, type ResultViewData } from "@/app/assignments/[id]/result-view";

function render(judgments: ResultViewData["judgments"]): string {
  return renderToStaticMarkup(<ResultView result={{ score: 7, maxScore: 10, status: "partial", judgments }} />);
}

describe("ResultView の判定の行", () => {
  it("ok の行は label を出し、否定の condition を出さない", () => {
    const html = render([
      { criterionId: "a", condition: "見出し（h1）が書かれていない", label: "見出し（h1）が書かれている", explain: "e", deduct: 2, status: "ok" },
    ]);
    expect(html).toContain("見出し（h1）が書かれている");
    expect(html).not.toContain("見出し（h1）が書かれていない");
  });

  it("保留の行は label を出し、condition を出さない", () => {
    const html = render([
      { criterionId: "r", condition: "考察が、課題の内容と合っていない", label: "考察が、課題の内容と合っている", explain: "e", deduct: 2, status: "pending" },
    ]);
    expect(html).toContain("考察が、課題の内容と合っている");
    expect(html).not.toContain("合っていない");
  });

  it("violated の行は condition と explain を出し、label を出さない", () => {
    const html = render([
      { criterionId: "a", condition: "段落（p）が書かれていない", label: "段落（p）が書かれている", explain: "p を書きます。", deduct: 2, status: "violated" },
    ]);
    expect(html).toContain("段落（p）が書かれていない");
    expect(html).toContain("p を書きます。");
    expect(html).not.toContain("段落（p）が書かれている");
  });

  it("label の無い古い判定は condition を出す", () => {
    const html = render([
      { criterionId: "a", condition: "古いokの条件", explain: "e", deduct: 1, status: "ok" },
      { criterionId: "b", condition: "古い保留の条件", explain: "e", deduct: 1, status: "pending" },
      { criterionId: "c", condition: "古い減点の条件", explain: "e", deduct: 1, status: "violated" },
    ]);
    for (const s of ["古いokの条件", "古い保留の条件", "古い減点の条件"]) expect(html).toContain(s);
  });
});
