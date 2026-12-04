import { describe, expect, it } from "vitest";
import { buildCourse, nextAfterLesson, writeInLabel } from "@/lib/course";
import type { Lesson } from "@/lib/content/lesson";
import type { Assignment } from "@/lib/content/schema";

const L = (id: string, day: number, order: number) =>
  ({ id, title: `T-${id}`, day, order, summary: "s", body: "b" }) as Lesson;
const A = (id: string, day: number, order: number) =>
  ({ id, title: `T-${id}`, day, order }) as unknown as Assignment;

const ids = (c: ReturnType<typeof buildCourse>) =>
  c.map((d) => ({
    day: d.day,
    ids: d.items.map((i) => (i.kind === "lesson" ? i.lesson.id : i.assignment.id)),
  }));

describe("buildCourse", () => {
  it("orders days ascending and items by order", () => {
    const course = buildCourse(
      [A("a2", 5, 2), A("a3", 5, 3), A("a5", 5, 5)],
      [L("l4", 5, 4), L("l1", 5, 1), L("l0", 0, 1)],
    );
    expect(ids(course)).toEqual([
      { day: 0, ids: ["l0"] },
      { day: 5, ids: ["l1", "a2", "a3", "l4", "a5"] },
    ]);
  });

  it("puts the lesson first on an order tie, then by id", () => {
    const course = buildCourse([A("a", 1, 1), A("b", 1, 1)], [L("z", 1, 1)]);
    expect(ids(course)[0].ids).toEqual(["z", "a", "b"]);
  });
});

describe("nextAfterLesson", () => {
  const course = buildCourse([A("a1", 1, 1)], [L("l0", 0, 1), L("l1", 1, 2)]);
  it("crosses a day boundary", () => {
    expect(nextAfterLesson(course, "l0")).toEqual({ kind: "assignment", id: "a1", title: "T-a1" });
  });
  it("returns null on the last item", () => {
    expect(nextAfterLesson(course, "l1")).toBeNull();
  });
  it("returns null for an unknown lesson", () => {
    expect(nextAfterLesson(course, "nope")).toBeNull();
  });
});

describe("writeInLabel", () => {
  it("names the tab and the language", () => {
    expect(writeInLabel("html")).toBe("HTML タブ（HTML）");
    expect(writeInLabel("css")).toBe("CSS タブ（CSS）");
    expect(writeInLabel("js")).toBe("JS タブ（JavaScript）");
  });
});
