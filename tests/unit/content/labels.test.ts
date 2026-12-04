import { describe, expect, test } from "vitest";
import { loadAllAssignments } from "@/lib/content/load";

/**
 * 1週目（〜5日目）の課題は、どの基準にも肯定の label がある。計画6の6日目からの課題には効かない。
 * js-01-loop は1週目の課題だが、6日目に置かれているので名前で足す
 */
const assignments = loadAllAssignments().filter((a) => a.day <= 5 || a.id === "js-01-loop");

describe("1週目の課題の label", () => {
  test("対象の課題がある", () => {
    expect(assignments.length).toBeGreaterThan(0);
  });
  test.each(assignments.flatMap((a) => a.criteria.map((c) => [`${a.id}/${c.id}`, c] as const)))("%s", (_, c) => {
    expect(c.label).toBeTruthy();
    expect(c.label).not.toBe(c.condition);
    expect(c.label).not.toMatch(/(ない|ません)$/);
  });
});
