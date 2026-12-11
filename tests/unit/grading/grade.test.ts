import { describe, expect, test } from "vitest";
import {
  applyAiJudgments,
  gradeSubmission,
  scoreFromJudgments,
  type AiTry,
  type AiVerdict,
  type Judgment,
} from "@/lib/grading/grade";
import type { CheckInput } from "@/lib/grading/checks";
import { getAssignment } from "@/lib/content/load";
import type { Assignment } from "@/lib/content/schema";
import { EMPTY_RUN_RESULT } from "@/lib/runner/srcdoc";

function assignmentWith(o: { points: number; deducts: number[]; ai?: boolean }): Assignment {
  return {
    id: "t", title: "t", day: 1, order: 0, points: o.points, statement: "s", reflectionPrompt: "r",
    writeIn: "html", lesson: "day1-html",
    starter: { html: "", css: "", js: "" }, track: "core", contentVersion: "v",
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

describe("applyAiJudgments", () => {
  const run: AiTry = { at: "2026-12-10T00:00:00.000Z", on: "2026-12-10", result: "running" };
  const okTry: AiTry = { at: "2026-12-10T00:00:05.000Z", on: "2026-12-10", result: "ok" };
  const progOk: Judgment = { criterionId: "prog", condition: "p", explain: "e", deduct: 3, status: "ok" };
  const reflPending: Judgment = {
    criterionId: "reflection", condition: "r", explain: "e", deduct: 2, status: "pending", aiRev: 1, aiTries: [run],
  };
  const verdict = (o: Partial<AiVerdict> = {}): AiVerdict => ({
    criterionId: "reflection", status: "violated", note: "n", mistakeId: "m1", unknown: false, noteReplaced: false, ...o,
  });

  test("考察を violated にすると deduct を引き、全部埋まれば graded", () => {
    const r = applyAiJudgments([progOk, reflPending], 10, [verdict()], okTry, "test-model");
    expect(r.score).toBe(8);
    expect(r.status).toBe("graded");
    expect(r.judgments[1]).toMatchObject({
      status: "violated", by: "ai", note: "n", aiMistakeId: "m1", aiModel: "test-model", aiRev: 2, aiTries: [okTry],
    });
    expect(r.judgments[0]).toBe(progOk);
  });
  test("ok なら減点せず、mistakeId が null なら aiMistakeId を入れない", () => {
    const r = applyAiJudgments([progOk, reflPending], 10, [verdict({ status: "ok", mistakeId: null })], okTry, "test-model");
    expect(r.score).toBe(10);
    expect(r.judgments[1].status).toBe("ok");
    expect("aiMistakeId" in r.judgments[1]).toBe(false);
  });
  test("by のある要素（mentor・rule）には触らない", () => {
    const mentor: Judgment = { ...reflPending, status: "ok", by: "mentor" };
    const rule: Judgment = { ...reflPending, criterionId: "r2", status: "violated", by: "rule", note: "考察が書かれていません" };
    const r = applyAiJudgments(
      [progOk, mentor, rule], 10, [verdict(), verdict({ criterionId: "r2", status: "ok" })], okTry, "test-model",
    );
    expect(r.judgments[1]).toBe(mentor);
    expect(r.judgments[2]).toBe(rule);
    expect(r.score).toBe(8);
  });
  test("判定の無い pending の要素は pending のまま（partial）", () => {
    const other: Judgment = { ...reflPending, criterionId: "r2" };
    const r = applyAiJudgments([progOk, reflPending, other], 10, [verdict({ status: "ok" })], okTry, "test-model");
    expect(r.judgments[2]).toBe(other);
    expect(r.status).toBe("partial");
  });
  test("unknown が true のときだけ aiUnknown: true、noteReplaced のときだけ aiNoteReplaced: true", () => {
    const a = applyAiJudgments([reflPending], 10, [verdict()], okTry, "test-model").judgments[0];
    expect("aiUnknown" in a).toBe(false);
    expect("aiNoteReplaced" in a).toBe(false);
    const b = applyAiJudgments(
      [reflPending], 10, [verdict({ unknown: true, noteReplaced: true, mistakeId: null })], okTry, "test-model",
    ).judgments[0];
    expect(b.aiUnknown).toBe(true);
    expect(b.aiNoteReplaced).toBe(true);
  });
});
