import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/assignments/[id]/actions", () => ({ saveDraft: vi.fn() }));

import { revealResultIfStacked, SubmissionArea } from "@/app/assignments/[id]/submission-area";

function fakeSection() {
  return { scrollIntoView: vi.fn() };
}

describe("提出履歴を押したときの採点結果", () => {
  it("1 列表示（スマホ）では採点結果まで移る", () => {
    const el = fakeSection();
    revealResultIfStacked(el, () => ({ matches: false }));
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  });

  it("2 列表示（PC）では結果が横に見えているので移らない", () => {
    const el = fakeSection();
    const mq = vi.fn(() => ({ matches: true }));
    revealResultIfStacked(el, mq);
    expect(mq).toHaveBeenCalledWith("(min-width: 1024px)");
    expect(el.scrollIntoView).not.toHaveBeenCalled();
  });

  it("要素が無くてもこわれない", () => {
    expect(() => revealResultIfStacked(null, () => ({ matches: false }))).not.toThrow();
  });

  it("選んだ回が変わったことをスクリーンリーダーに伝える場所がある", () => {
    const html = renderToStaticMarkup(
      <SubmissionArea
        renderId="r"
        assignmentId="a"
        userId="u"
        reflectionPrompt="r"
        initialFiles={{ html: "", css: "", js: "" }}
        initialReflection=""
        initialSavedAt={null}
        initialTab="html"
        probes={null}
        runSteps={null}
        hasAiCriterion={false}
        initialHistory={[]}
        historyError={false}
        next={{ href: "/", label: "ホーム" }}
      />,
    );
    expect(html).toMatch(/<p role="status" class="sr-only"><\/p>/);
  });
});
