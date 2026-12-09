import { describe, expect, test } from "vitest";
import { gradeSubmission, scoreFromJudgments } from "@/lib/grading/grade";
import type { CheckInput } from "@/lib/grading/checks";
import { getAssignment } from "@/lib/content/load";
import type { Assignment } from "@/lib/content/schema";
import { EMPTY_RUN_RESULT } from "@/lib/runner/srcdoc";

function assignmentWith(o: { points: number; deducts: number[]; ai?: boolean }): Assignment {
  return {
    id: "t", title: "t", day: 1, order: 0, points: o.points, statement: "s", reflectionPrompt: "r",
    writeIn: "html", lesson: "day1-html",
    starter: { html: "", css: "", js: "" }, contentVersion: "v",
    criteria: [
      ...o.deducts.map((d, i) => ({
        id: `c${i}`, condition: `cond${i}`, deduct: d, explain: `exp${i}`,
        check: { type: "html_has" as const, selector: "h1" },
      })),
      ...(o.ai ? [{ id: "ai", condition: "ai", deduct: 5, explain: "e", check: { type: "ai" as const } }] : []),
    ],
  };
}
const empty: CheckInput = { html: "", css: "", js: "", reflection: "", run: EMPTY_RUN_RESULT };

describe("gradeSubmission", () => {
  test("減点の合計が満点を超えても0点で止まる", () => {
    const r = gradeSubmission(assignmentWith({ points: 10, deducts: [8, 8] }), empty);
    expect(r.score).toBe(0);
    expect(r.maxScore).toBe(10);
    expect(r.status).toBe("graded");
  });
  test("違反なしなら満点", () => {
    const r = gradeSubmission(assignmentWith({ points: 10, deducts: [8] }), { ...empty, html: "<h1>a</h1>" });
    expect(r.score).toBe(10);
    expect(r.judgments[0]).toMatchObject({ criterionId: "c0", status: "ok", condition: "cond0", explain: "exp0", deduct: 8 });
  });
  test("基準に label があるときだけ、判定に label を入れる", () => {
    const base = assignmentWith({ points: 10, deducts: [1, 1] });
    const a = { ...base, criteria: [{ ...base.criteria[0], label: "見出しがある" }, base.criteria[1]] };
    const r = gradeSubmission(a, empty);
    expect(r.judgments[0].label).toBe("見出しがある");
    expect("label" in r.judgments[1]).toBe(false);
  });
  test("ai 基準があれば partial で、その減点は数えない", () => {
    const r = gradeSubmission(assignmentWith({ points: 10, deducts: [3], ai: true }), empty);
    expect(r.status).toBe("partial");
    expect(r.score).toBe(7);
    expect(r.judgments.map((j) => j.criterionId)).toEqual(["c0", "ai"]);
    expect(r.judgments[1].status).toBe("pending");
  });
  test("js-01-loop サンプル: while で書いた提出は 10点減点", () => {
    const a = getAssignment("js-01-loop");
    const logs = Array.from({ length: 10 }, (_, i) => String(i + 1));
    const r = gradeSubmission(a!, {
      ...empty,
      js: "let i=1; while(i<=10){console.log(i); i++}",
      run: { ...EMPTY_RUN_RESULT, logs },
    });
    const st = Object.fromEntries(r.judgments.map((j) => [j.criterionId, j.status]));
    expect(st).toEqual({
      "uses-for": "violated",
      "no-while": "violated",
      output: "ok",
      "one-log": "ok",
      reflection: "pending",
    });
    expect(r.score).toBe(10);
    expect(r.maxScore).toBe(20);
    expect(r.status).toBe("partial");
  });
});

describe("scoreFromJudgments", () => {
  test("violated の deduct だけを引き、0点で止まる", () => {
    const js = [
      { status: "ok" as const, deduct: 3 },
      { status: "violated" as const, deduct: 4 },
    ];
    expect(scoreFromJudgments(js, 10)).toEqual({ score: 6, status: "graded" });
    expect(scoreFromJudgments(js, 2)).toEqual({ score: 0, status: "graded" });
  });
  test("保留が残れば partial、保留の deduct は引かない", () => {
    expect(scoreFromJudgments([{ status: "pending", deduct: 5 }], 10)).toEqual({ score: 10, status: "partial" });
  });
  test("判定が無ければ満点の graded", () => {
    expect(scoreFromJudgments([], 10)).toEqual({ score: 10, status: "graded" });
  });
});
