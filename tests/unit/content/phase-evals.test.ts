import { describe, expect, test } from "vitest";
import {
  checkPhaseEvals,
  loadAllPhases,
  loadPhaseEvals,
  PHASE_IDS,
  type PhaseEvalExample,
  type PhaseId,
} from "@/lib/content/phase";

const phases = loadAllPhases();

/** plan だけ差しかえ、他のフェーズは本物の問題集のまま。 */
function withPlan(examples: PhaseEvalExample[]): Record<PhaseId, PhaseEvalExample[]> {
  return { ...loadPhaseEvals(), plan: examples };
}

/** plan の基準 id で、ok と improve が交互に入る例を n 件作る。 */
function planExamples(n: number): PhaseEvalExample[] {
  const ids = phases.find((p) => p.id === "plan")!.criteria.map((c) => c.id);
  return Array.from({ length: n }, (_, i) => ({
    id: `ex-${i + 1}`,
    note: "テスト用",
    remaining_days: 40,
    body: "本文",
    expected: Object.fromEntries(
      ids.map((id) => [id, i % 2 === 0 ? "ok" : "improve"]),
    ) as Record<string, "ok" | "improve">,
  }));
}

describe("問題集", () => {
  test("本物の問題集は checkPhaseEvals でエラーなし", () => {
    const evals = loadPhaseEvals();
    expect(Object.keys(evals).sort()).toEqual([...PHASE_IDS].sort());
    expect(checkPhaseEvals(phases, evals)).toEqual([]);
  });

  test("8件ならエラーなし（テスト用の例の形が正しいことの確認）", () => {
    expect(checkPhaseEvals(phases, withPlan(planExamples(8)))).toEqual([]);
  });

  test("7件ならエラー", () => {
    const errors = checkPhaseEvals(phases, withPlan(planExamples(7)));
    expect(errors.some((e) => e.includes("plan") && e.includes("8件"))).toBe(true);
  });

  test("expected のキーが基準 id と違えばエラー", () => {
    const examples = planExamples(8);
    const { problem, ...rest } = examples[0].expected;
    examples[0].expected = { ...rest, problme: problem };
    const errors = checkPhaseEvals(phases, withPlan(examples));
    expect(errors.some((e) => e.includes("ex-1") && e.includes("problem"))).toBe(true);
    expect(errors.some((e) => e.includes("ex-1") && e.includes("problme"))).toBe(true);
  });

  test("ある基準が全部 ok ならエラー", () => {
    const examples = planExamples(8).map((ex) => ({
      ...ex,
      expected: { ...ex.expected, scope: "ok" as const },
    }));
    const errors = checkPhaseEvals(phases, withPlan(examples));
    expect(
      errors.some((e) => e.includes("plan") && e.includes("scope") && e.includes("improve")),
    ).toBe(true);
  });

  test("例 id がフェーズ内で重複したらエラー", () => {
    const examples = planExamples(8);
    examples[1].id = "ex-1";
    const errors = checkPhaseEvals(phases, withPlan(examples));
    expect(errors.some((e) => e.includes("ex-1") && e.includes("重複"))).toBe(true);
  });
});
