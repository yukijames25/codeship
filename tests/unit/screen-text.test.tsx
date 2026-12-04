import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultView } from "@/app/assignments/[id]/result-view";
import { dayHeading, progressLabel, runErrorText, scoreLabel } from "@/lib/screen-text";

describe("screen-text", () => {
  it("scoreLabel", () => {
    expect(scoreLabel({ score: 7, maxScore: 10, status: "partial" })).toBe("暫定 7/10点（考察の採点は準備中です）");
    expect(scoreLabel({ score: 7, maxScore: 10, status: "graded" })).toBe("7/10点");
  });
  it("runErrorText", () => {
    expect(runErrorText("CODESHIP_LOOP_LIMIT")).toBe("ループが長すぎたので止めました（無限ループになっていませんか？）");
    expect(runErrorText("x")).toBe("x");
  });
  it("dayHeading", () => {
    expect(dayHeading(0, "course")).toBe("はじめに");
    expect(dayHeading(2, "course")).toBe("2日目の目安");
    expect(dayHeading(0, "lesson")).toBe("はじめに");
    expect(dayHeading(3, "lesson")).toBe("3日目の解説");
  });
  it("progressLabel", () => {
    expect(progressLabel({ bestScore: null, maxScore: 10, latestStatus: null })).toBe("未提出");
    expect(progressLabel({ bestScore: 7, maxScore: 10, latestStatus: "partial" })).toBe("最高点 7/10（暫定）");
    expect(progressLabel({ bestScore: 10, maxScore: 10, latestStatus: "graded" })).toBe("最高点 10/10");
  });
  it("ResultView は共有ラベルを表示する", () => {
    const html = renderToStaticMarkup(
      <ResultView
        result={{
          score: 7,
          maxScore: 10,
          status: "graded",
          judgments: [
            { criterionId: "a", status: "ok", condition: "A" },
            { criterionId: "b", status: "pending", condition: "B" },
            { criterionId: "c", status: "violated", condition: "C", deduct: 3, explain: "E" },
          ] as never,
        }}
      />,
    );
    for (const s of ["できています", "保留", "できていません", "-3点"]) expect(html).toContain(s);
  });
});
