import path from "node:path";
import { describe, expect, test } from "vitest";
import { checkLessonRefs, LessonFileError, lessonLengthWarnings, loadAllLessons } from "@/lib/content/lesson";
import { loadAllAssignments } from "@/lib/content/load";

const fx = (name: string) => path.join(__dirname, "fixtures", name);

describe("loadAllLessons", () => {
  test("day→order で並べ、本文を取り出す", () => {
    const list = loadAllLessons(fx("lessons-valid"));
    expect(list.map((l) => l.id)).toEqual(["l-day1-a", "l-day1-b", "l-day2"]);
    expect(list[0]).toMatchObject({ title: "タイトルa", day: 1, order: 0, summary: "要約a" });
    expect(list[0].body).toContain("本文a");
    expect(list[0].body).not.toContain("summary");
  });

  test("summary がなければファイル名つきエラー", () => {
    expect(() => loadAllLessons(fx("lessons-no-summary"))).toThrow(/lessons-no-summary\/x\.md/);
    expect(() => loadAllLessons(fx("lessons-no-summary"))).toThrow(LessonFileError);
  });

  test("id とファイル名が違えばエラー", () => {
    expect(() => loadAllLessons(fx("lessons-name-mismatch"))).toThrow(/一致しません/);
  });

  test("壊れた try ブロックはエラー", () => {
    expect(() => loadAllLessons(fx("lessons-bad-try"))).toThrow(/lessons-bad-try\/x\.md/);
  });

  test("id の重複はエラー", () => {
    expect(() => loadAllLessons(fx("lessons-dup-id"))).toThrow(/重複/);
  });
});

describe("checkLessonRefs", () => {
  test("存在しない lesson を指す課題を報告する", () => {
    const assignments = loadAllAssignments(fx("valid")).map((a, i) => ({ ...a, lesson: i === 0 ? "nope" : "l-day1-a" }));
    const lessons = loadAllLessons(fx("lessons-valid"));
    const errors = checkLessonRefs(assignments, lessons);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("nope");
  });

  test("すべて存在すれば空", () => {
    const lessons = loadAllLessons(fx("lessons-valid"));
    const assignments = loadAllAssignments(fx("valid")).map((a) => ({ ...a, lesson: "l-day1-a" }));
    expect(checkLessonRefs(assignments, lessons)).toEqual([]);
  });
});

describe("lessonLengthWarnings", () => {
  test("上限を超えた解説だけ警告する", () => {
    const lessons = loadAllLessons(fx("lessons-valid"));
    expect(lessonLengthWarnings(lessons)).toEqual([]);
    expect(lessonLengthWarnings(lessons, 3)).toHaveLength(3);
  });
});
