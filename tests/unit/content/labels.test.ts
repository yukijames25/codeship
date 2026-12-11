import { describe, expect, test } from "vitest";
import { writeInLabel, writeTabsOf } from "@/lib/course";
import { loadAllAssignments, loadExtraAssignments } from "@/lib/content/load";

/** どの課題も（発展課題も）、どの基準にも label がある */
const assignments = [...loadAllAssignments(), ...loadExtraAssignments()];

/**
 * 「X をしていない」ことを確かめる基準。X が無ければ ✓ になるので、label は「X は無い」としか言えない。
 * ここだけは、label が「ない」で終わってよい
 */
const NEGATIVE = new Set([
  "html-01-heading/p-inside-h1",
  "html-01-heading/no-fullwidth-space-in-tag",
  "html-02-list/no-fullwidth-space-in-tag",
  "js-01-loop/no-while",
  "js-01-loop/one-log",
  "js-02-calc/no-answer-number",
  "js-03-variables/no-direct-name",
  "js-05-array/no-hardcode",
  "mini-02-shift/no-hardcode",
]);

describe("課題の label", () => {
  test("対象の課題がある", () => {
    expect(assignments.length).toBeGreaterThan(0);
    const keys = new Set(assignments.flatMap((a) => a.criteria.map((c) => `${a.id}/${c.id}`)));
    for (const k of NEGATIVE) expect(keys).toContain(k);
  });
  test.each(assignments.flatMap((a) => a.criteria.map((c) => [`${a.id}/${c.id}`, c] as const)))("%s", (key, c) => {
    expect(c.label).toBeTruthy();
    expect(c.label).not.toBe(c.condition);
    if (!NEGATIVE.has(key)) expect(c.label).not.toMatch(/(ない|ません)$/);
  });
});

describe("書く場所", () => {
  test("mini-02-shift は 3 つのタブすべてに書く", () => {
    const a = assignments.find((x) => x.id === "mini-02-shift");
    expect(a).toBeDefined();
    expect(writeTabsOf(a!)).toEqual(["html", "css", "js"]);
    const label = writeInLabel(writeTabsOf(a!));
    expect(label).toMatch(/HTML/);
    expect(label).toMatch(/CSS/);
    expect(label).toMatch(/JS/);
  });
});
