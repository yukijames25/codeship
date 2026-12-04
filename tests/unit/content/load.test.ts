import path from "node:path";
import { describe, expect, test } from "vitest";
import { AssignmentFileError, loadAllAssignments } from "@/lib/content/load";

const fixtureDir = (name: string) => path.join(__dirname, "fixtures", name);

describe("loadAllAssignments", () => {
  test("YAML を camelCase の Assignment に変換し、day→order で並べる", () => {
    const list = loadAllAssignments(fixtureDir("valid"));
    expect(list.map((a) => a.id)).toEqual(["a-day1-1", "a-day1-2", "a-day2-1"]);
    expect(list[0].reflectionPrompt).toBe("考察の問い");
    expect(list[0].contentVersion).toMatch(/^[0-9a-f]{12}$/);
  });

  test("減点の合計が満点を超えても読み込める", () => {
    const list = loadAllAssignments(fixtureDir("over-deduct"));
    expect(list).toHaveLength(1);
  });

  test("不明な check.type はファイル名つきで AssignmentFileError", () => {
    expect(() => loadAllAssignments(fixtureDir("bad-type"))).toThrow(/bad-type\/x\.yaml/);
    expect(() => loadAllAssignments(fixtureDir("bad-type"))).toThrow(AssignmentFileError);
  });

  test("id の重複はエラー", () => {
    expect(() => loadAllAssignments(fixtureDir("dup-id"))).toThrow(/重複/);
  });

  test("ファイル名と id が違えばエラー", () => {
    expect(() => loadAllAssignments(fixtureDir("name-mismatch"))).toThrow(/name-mismatch\/x\.yaml/);
  });

  test("criteria の id が課題内で重複したらエラー", () => {
    expect(() => loadAllAssignments(fixtureDir("dup-criteria"))).toThrow(/c1/);
  });

  test.each([
    ["bad-regex", /bad-regex\/x\.yaml.*正規表現/],
    ["bad-flags", /bad-flags\/x\.yaml.*正規表現/],
    ["bad-selector", /bad-selector\/x\.yaml.*セレクタ/],
    ["bad-css-selector", /bad-css-selector\/x\.yaml.*セレクタ/],
    ["bad-node", /bad-node\/x\.yaml.*criteria\.0\.check\.node.*Invalid string/],
    ["unknown-key", /unknown-key\/x\.yaml.*deduc/],
  ])("不正な %s はファイル名つきでエラー", (name, re) => {
    expect(() => loadAllAssignments(fixtureDir(name))).toThrow(re);
    expect(() => loadAllAssignments(fixtureDir(name))).toThrow(AssignmentFileError);
  });

  test("ディレクトリが無ければ AssignmentFileError", () => {
    expect(() => loadAllAssignments(fixtureDir("nope"))).toThrow(AssignmentFileError);
  });

  test("実際の課題は読み込め、js-01-loop の基準が決まった形をしている", () => {
    const list = loadAllAssignments();
    // 課題は増えていくので、既存の3問が含まれ、重複が無いことだけを確かめる
    const ids = list.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(["html-01-heading", "css-01-color", "js-01-loop"]));
    expect(new Set(ids).size).toBe(ids.length);
    const js = list.find((a) => a.id === "js-01-loop")!;
    expect(js.points).toBe(20);
    expect(js.criteria.map((c) => [c.id, c.deduct, c.check.type])).toEqual([
      ["uses-for", 8, "js_uses"],
      ["no-while", 2, "js_not_uses"],
      ["output", 4, "console_equals"],
      ["one-log", 3, "regex"],
      ["reflection", 3, "ai"],
    ]);
  });
});
