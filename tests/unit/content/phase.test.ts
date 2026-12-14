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
  test("企画の書き方に、レビューのあと進む前にメンターへ伝えることが書いてある（進むのは止めない）", () => {
    const guide = getPhase("plan").guide;
    expect(guide).toMatch(/要件定義に進む前に/);
    expect(guide).toMatch(/メンターに/);
  });

  test("5つのフェーズを order の順に読む（最後が振り返り）", () => {
    expect(loadAllPhases().map((p) => p.id)).toEqual(["plan", "requirements", "design", "tasks", "retro"]);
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
    expect(getPhase("retro").criteria.map((c) => c.id)).toEqual([
      "built-and-not",
      "stumble",
      "ai-use",
      "own-words",
    ]);
  });

  test("振り返りのひな形に、基準の見出しがそろっている", () => {
    const t = getPhase("retro").template;
    for (const h of ["作ったもの／作らなかったもの", "つまずきと乗り越え方", "AI の使い方", "アプリの構成"]) {
      expect(t).toContain(`## ${h}`);
    }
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

  test("checkPhases: ひな形が項目ごとの形で読めなければエラー", () => {
    const phases = loadAllPhases().map((p) => (p.id === "plan" ? { ...p, template: "# 企画\n\n#### x\n" } : p));
    const errors = checkPhases(phases);
    expect(errors.some((m) => m.startsWith("フェーズ「plan」のひな形を項目ごとの欄に分けられません（"))).toBe(true);
  });

  test("checkPhases: 今のひな形ではエラーが無い", () => {
    expect(checkPhases(loadAllPhases())).toEqual([]);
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
