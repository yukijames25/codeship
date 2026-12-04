import { describe, expect, test } from "vitest";
import { loadAllAssignments } from "@/lib/content/load";

/** 1週目（〜6日目）の課題は、どの基準にも label がある。計画6の課題（7日目から）には効かない */
const assignments = loadAllAssignments().filter((a) => a.day <= 6);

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
]);

describe("1週目の課題の label", () => {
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
