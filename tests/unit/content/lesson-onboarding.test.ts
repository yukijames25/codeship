import { describe, expect, test } from "vitest";
import { loadAllLessons } from "@/lib/content/lesson";

const lessons = loadAllLessons();
const byId = (id: string) => {
  const l = lessons.find((x) => x.id === id);
  if (!l) throw new Error(`lesson ${id} が見つかりません`);
  return l;
};
/** 最初の見出し（## ）より前の、導入の部分 */
const intro = (id: string) => byId(id).body.split(/^## /m)[0];

describe("0日目: パソコンで進めることを最初に伝える", () => {
  test("使い方の解説は、最初の見出しの前でパソコンのブラウザで使うと伝える", () => {
    const t = intro("day0-how-to-use");
    expect(t).toContain("パソコン");
    expect(t).toContain("スマホ");
  });
});

describe("ミニ制作のある日: 翌日にずれてもよいと伝える", () => {
  test.each(["day5-review", "day15-review"])("%s の導入に、ずれてもかまわないと書く", (id) => {
    expect(intro(id)).toContain("ずれてもかまいません");
  });
});
