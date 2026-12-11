import { describe, expect, it } from "vitest";
import { runCheck } from "@/lib/grading/checks";
import { gradeSubmission } from "@/lib/grading/grade";
import { loadAllAssignments, loadExtraAssignments } from "@/lib/content/load";
import { readSolution } from "../../helpers/solutions";

describe("模範解答", () => {
  // 発展課題にも模範解答を用意する
  const assignments = [...loadAllAssignments(), ...loadExtraAssignments()];

  it("課題が1つ以上ある", () => {
    expect(assignments.length).toBeGreaterThan(0);
  });

  for (const a of assignments) {
    describe(a.id, () => {
      it("模範解答の fixture がある", () => {
        expect(
          readSolution(a.id),
          `tests/fixtures/solutions/${a.id}.json がありません。模範解答を追加してください`,
        ).not.toBeNull();
      });

      it("満点になる（ai 基準だけが保留）", () => {
        const fx = readSolution(a.id);
        if (!fx) return expect.fail(`tests/fixtures/solutions/${a.id}.json がありません`);
        const r = gradeSubmission(a, fx);
        const violated = r.judgments.filter((j) => j.status === "violated");
        expect(violated, JSON.stringify(violated)).toEqual([]);
        expect(r.score).toBe(a.points);
        expect(r.status).toBe(a.criteria.some((c) => c.check.type === "ai") ? "partial" : "graded");
      });

      it("DOM の情報が無い（古い画面の）提出でも満点になる", () => {
        const fx = readSolution(a.id);
        if (!fx) return expect.fail(`tests/fixtures/solutions/${a.id}.json がありません`);
        const r = gradeSubmission(a, { ...fx, run: { ...fx.run, dom: undefined } });
        const violated = r.judgments.filter((j) => j.status === "violated");
        expect(violated, JSON.stringify(violated)).toEqual([]);
        expect(r.score).toBe(a.points);
      });

      it("console_equals の期待行と fixture の run.logs が一致する", () => {
        const fx = readSolution(a.id);
        if (!fx) return expect.fail(`tests/fixtures/solutions/${a.id}.json がありません`);
        for (const c of a.criteria) {
          if (c.check.type === "console_equals") {
            expect(fx.run.logs, c.id).toEqual(c.check.lines);
            expect(runCheck(c.check, fx).status).toBe("ok");
          }
        }
      });
    });
  }
});
