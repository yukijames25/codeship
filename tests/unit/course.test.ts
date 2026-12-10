import { describe, expect, it } from "vitest";
import {
  buildCourse,
  lessonsBefore,
  nextAfterAssignment,
  nextAfterLesson,
  writeInLabel,
  writeTabsOf,
} from "@/lib/course";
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

describe("nextAfterAssignment", () => {
  const course = buildCourse([A("a1", 1, 2), A("a2", 2, 1)], [L("l0", 0, 1), L("l1", 1, 3)]);
  it("returns the following lesson on the same day", () => {
    expect(nextAfterAssignment(course, "a1")).toEqual({ kind: "lesson", id: "l1", title: "T-l1" });
  });
  it("crosses a day boundary", () => {
    expect(nextAfterAssignment(buildCourse([A("a1", 1, 1), A("a2", 2, 1)], []), "a1")).toEqual({
      kind: "assignment",
      id: "a2",
      title: "T-a2",
    });
  });
  it("returns null on the last item", () => {
    expect(nextAfterAssignment(course, "a2")).toBeNull();
  });
  it("does not match a lesson with the same id", () => {
    expect(nextAfterAssignment(course, "l0")).toBeNull();
  });
  it("returns null for an unknown assignment", () => {
    expect(nextAfterAssignment(course, "nope")).toBeNull();
  });
});

describe("lessonsBefore", () => {
  const course = buildCourse(
    [A("a1", 1, 2), A("a2", 2, 2)],
    [L("l0a", 0, 1), L("l0b", 0, 2), L("l1", 1, 1), L("l2", 2, 1), L("l3", 3, 1)],
  );
  it("lists the lessons before the assignment, day 0 included, in course order", () => {
    expect(lessonsBefore(course, "a1").map((l) => l.id)).toEqual(["l0a", "l0b", "l1"]);
    expect(lessonsBefore(course, "a2").map((l) => l.id)).toEqual(["l0a", "l0b", "l1", "l2"]);
    expect(lessonsBefore(course, "a1")[0]).toEqual({ id: "l0a", title: "T-l0a" });
  });
  it("returns [] for an unknown assignment", () => {
    expect(lessonsBefore(course, "nope")).toEqual([]);
  });
  it("lists every earlier lesson when nothing is submitted", () => {
    expect(lessonsBefore(course, "a2", new Set()).map((l) => l.id)).toEqual(["l0a", "l0b", "l1", "l2"]);
  });
  it("starts after the last submitted assignment before it", () => {
    // 別の端末やデータを消したあとでも、提出済みの課題より前の解説（0日目など）へ戻さない
    expect(lessonsBefore(course, "a2", new Set(["a1"])).map((l) => l.id)).toEqual(["l2"]);
  });
  it("ignores submitted ids that are not in the course or come after it", () => {
    expect(lessonsBefore(course, "a1", new Set(["nope", "a2"])).map((l) => l.id)).toEqual(["l0a", "l0b", "l1"]);
  });
});

describe("writeInLabel", () => {
  it("names the tab and the language", () => {
    expect(writeInLabel("html")).toBe("HTML タブ（HTML）");
    expect(writeInLabel("css")).toBe("CSS タブ（CSS）");
    expect(writeInLabel("js")).toBe("JS タブ（JavaScript）");
  });
  it("1つだけの列は、1つのときと同じ文", () => {
    expect(writeInLabel(["css"])).toBe("CSS タブ（CSS）");
  });
  it("2つ以上はタブの名前を「、」と「と」でつなぐ", () => {
    expect(writeInLabel(["html", "css"])).toBe("HTML タブと CSS タブ");
    expect(writeInLabel(["html", "css", "js"])).toBe("HTML タブ、CSS タブと JS タブ");
  });
});

describe("writeTabsOf", () => {
  it("writeTabs が無ければ writeIn だけ", () => {
    expect(writeTabsOf({ writeIn: "js" })).toEqual(["js"]);
  });
  it("writeTabs があればそれを返す", () => {
    expect(writeTabsOf({ writeIn: "html", writeTabs: ["html", "css"] })).toEqual(["html", "css"]);
  });
});
