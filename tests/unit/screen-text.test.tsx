import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultView } from "@/app/assignments/[id]/result-view";
import { dayHeading, judgmentText, progressLabel, runErrorText, runStepsText, scoreLabel } from "@/lib/screen-text";
import type { RunStep } from "@/lib/runner/steps";

/** spec §5.3 の mini-03 の台本（12手・reload 2回） */
const MINI_03_STEPS: RunStep[] = [
  { kind: "fill", selector: "#item", value: "ジュース" },
  { kind: "fill", selector: "#price", value: "150" },
  { kind: "click", selector: "#add" },
  { kind: "fill", selector: "#item", value: "パン" },
  { kind: "fill", selector: "#price", value: "200" },
  { kind: "click", selector: "#add" },
  { kind: "reload" },
  { kind: "click", selector: "#clear" },
  { kind: "fill", selector: "#item", value: "おにぎり" },
  { kind: "fill", selector: "#price", value: "80" },
  { kind: "click", selector: "#add" },
  { kind: "reload" },
];

describe("screen-text", () => {
  it("scoreLabel", () => {
    expect(scoreLabel({ score: 7, maxScore: 10, status: "partial" })).toBe("暫定 7/10点（考察はメンターが読んで判定します）");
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
    expect(progressLabel({ bestScore: 7, maxScore: 10, latestStatus: "partial", attempts: 2 })).toBe(
      "最高点 7/10（暫定）・提出2回",
    );
    expect(progressLabel({ bestScore: null, maxScore: 10, latestStatus: null, attempts: 0 })).toBe("未提出");
  });
  it("judgmentText は ok・保留なら label、減点なら condition を返す", () => {
    expect(
      judgmentText({ status: "ok", condition: "見出し（h1）が書かれていない", label: "見出し（h1）が書かれている" }),
    ).toBe("見出し（h1）が書かれている");
    expect(judgmentText({ status: "pending", condition: "c", label: "l" })).toBe("l");
    expect(judgmentText({ status: "violated", condition: "c", label: "l" })).toBe("c");
    expect(judgmentText({ status: "ok", condition: "c" })).toBe("c");
    expect(judgmentText({ status: "pending", condition: "c" })).toBe("c");
  });
  it("runStepsText は台本の1手を1行の説明にする", () => {
    const lines = runStepsText(MINI_03_STEPS);
    expect(lines).toHaveLength(12);
    expect(lines[0]).toBe("`#item` に「ジュース」と入力");
    expect(lines[2]).toBe("`#add` を押す");
    expect(lines[6]).toBe("もう一度「実行」する（保存したデータはそのまま）");
    expect(lines[11]).toBe("もう一度「実行」する（保存したデータはそのまま）");
  });
  it("runStepsText は wait を秒で書く", () => {
    expect(runStepsText([{ kind: "wait", ms: 800 }])).toEqual(["0.8秒待つ"]);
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
