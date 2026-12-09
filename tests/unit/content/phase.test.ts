import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  checkPhases,
  getPhase,
  isPhaseId,
  loadAllPhases,
  loadLearnedScope,
  PhaseFileError,
} from "@/lib/content/phase";

describe("フェーズの読み込み", () => {
  test("4つのフェーズを order の順に読む", () => {
    expect(loadAllPhases().map((p) => p.id)).toEqual(["plan", "requirements", "design", "tasks"]);
  });

  test("基準 id が決めたとおり", () => {
    expect(getPhase("plan").criteria.map((c) => c.id)).toEqual([
      "problem",
      "scope",
      "workplace",
      "no-real-names",
    ]);
    expect(getPhase("requirements").criteria.map((c) => c.id)).toEqual([
      "priority",
      "fits",
      "screens",
      "roles",
    ]);
    expect(getPhase("design").criteria.map((c) => c.id)).toEqual([
      "screens",
      "flow",
      "data",
      "architecture",
    ]);
    expect(getPhase("tasks").criteria.map((c) => c.id)).toEqual([
      "daily",
      "fits",
      "order",
      "done-check",
    ]);
  });

  test("本物の内容は checkPhases でエラーなし", () => {
    expect(checkPhases(loadAllPhases())).toEqual([]);
  });

  test("タスク分解のひな形に表が無ければエラー", () => {
    const phases = loadAllPhases().map((p) =>
      p.id === "tasks" ? { ...p, template: "# タスク分解\n\n- 1日目: 画面を作る\n" } : p,
    );
    const errors = checkPhases(phases);
    expect(errors.some((m) => m.includes("タスク分解のひな形"))).toBe(true);
  });

  test("基準が3つ未満・id の重複・フェーズの不足はエラー", () => {
    const phases = loadAllPhases();
    const plan = phases[0];
    const broken = [
      { ...plan, criteria: [plan.criteria[0], plan.criteria[0]] },
      ...phases.slice(1, 3),
    ];
    const errors = checkPhases(broken);
    expect(errors.some((m) => m.includes("3つ以上"))).toBe(true);
    expect(errors.some((m) => m.includes("重複"))).toBe(true);
    expect(errors.some((m) => m.includes("tasks"))).toBe(true);
  });

  test("ファイル名と id が違うとエラー", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "phases-"));
    try {
      const src = fs.readFileSync(path.join(process.cwd(), "content/phases/plan.yaml"), "utf8");
      fs.writeFileSync(path.join(dir, "other.yaml"), src);
      expect(() => loadAllPhases(dir)).toThrow(PhaseFileError);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("形が違うとエラー（ファイルの場所つき）", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "phases-"));
    try {
      fs.writeFileSync(path.join(dir, "plan.yaml"), "id: plan\norder: 1\ntitle: 企画\n");
      expect(() => loadAllPhases(dir)).toThrow(/plan\.yaml/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("isPhaseId", () => {
    expect(isPhaseId("plan")).toBe(true);
    expect(isPhaseId("build")).toBe(false);
  });

  test("習得範囲は両方とも空でない", () => {
    const scope = loadLearnedScope();
    expect(scope.basics.length).toBeGreaterThan(0);
    expect(scope.development.length).toBeGreaterThan(0);
  });
});
