import path from "node:path";
import { describe, expect, test } from "vitest";
import { checkLessonFigures, type Lesson, lessonFigures, loadAllLessons, loadExtraLessons } from "@/lib/content/lesson";

const fxPublic = path.join(__dirname, "fixtures", "figures", "public");
const repoPublic = path.join(__dirname, "..", "..", "..", "public");

function lesson(body: string): Lesson {
  return { id: "l-fig", title: "t", day: 1, order: 0, summary: "s", body, track: "core" };
}

describe("lessonFigures", () => {
  test("本文の ![説明](パス) をすべて拾う", () => {
    const body = "前\n\n![箱の中に箱がある](/lessons/a.svg)\n\n中\n\n![2つ目の絵](/lessons/b.svg)\n";
    expect(lessonFigures(body)).toEqual([
      { alt: "箱の中に箱がある", src: "/lessons/a.svg" },
      { alt: "2つ目の絵", src: "/lessons/b.svg" },
    ]);
  });

  test("ふつうのリンクは拾わない", () => {
    expect(lessonFigures("[リンク](/lessons/a.svg)")).toEqual([]);
  });
});

describe("checkLessonFigures", () => {
  test("public にある正しい SVG で、説明があれば問題なし", () => {
    expect(checkLessonFigures([lesson("![小さな四角の絵](/lessons/ok.svg)")], fxPublic)).toEqual([]);
  });

  test("public に無い図を報告する", () => {
    const errors = checkLessonFigures([lesson("![無い絵の説明](/lessons/nope.svg)")], fxPublic);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("l-fig");
    expect(errors[0]).toContain("nope.svg");
  });

  test("説明（alt）が空・1文字・「図」だけなら報告する", () => {
    for (const alt of ["", " ", "a", "図", " 図 "]) {
      const errors = checkLessonFigures([lesson(`![${alt}](/lessons/ok.svg)`)], fxPublic);
      expect(errors, `alt「${alt}」`).toHaveLength(1);
      expect(errors[0]).toMatch(/説明/);
    }
  });

  test("/lessons/名前.svg 以外を指す画像は報告する", () => {
    for (const src of ["https://example.com/a.svg", "/lessons/a.png", "/other/a.svg", "/lessons/../x.svg"]) {
      const errors = checkLessonFigures([lesson(`![外の絵の説明](${src})`)], fxPublic);
      expect(errors, src).toHaveLength(1);
    }
  });

  test("script・イベント属性・外への参照（href・url()）・一番外の viewBox なしの SVG を報告する", () => {
    for (const name of ["script", "onload", "href", "xlink", "css-url", "no-viewbox", "inner-viewbox-only"]) {
      const errors = checkLessonFigures([lesson(`![よくない絵の説明](/lessons/${name}.svg)`)], fxPublic);
      expect(errors, name).toHaveLength(1);
      expect(errors[0]).toContain(`${name}.svg`);
    }
  });

  test("いまの解説が指す図は、すべて正しい（発展課題の解説も）", () => {
    const lessons = [...loadAllLessons(), ...loadExtraLessons()];
    expect(lessons.some((l) => lessonFigures(l.body).length > 0)).toBe(true);
    expect(checkLessonFigures(lessons, repoPublic)).toEqual([]);
  });
});
