import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TodayTask } from "@/app/today-task";

const assignment = { id: "html-01-heading", title: "見出し", day: 1 };
const day1 = { id: "day1-html", title: "HTML とは" };
const day0 = { id: "day0-what-is-programming", title: "プログラミングって何？" };

describe("TodayTask（サーバー描画: まだ何も読んでいない前提）", () => {
  it("課題の解説より前に、0日目の解説を案内する", () => {
    const html = renderToStaticMarkup(
      <TodayTask userId="u1" assignment={assignment} lesson={day1} earlierLessons={[day0, day1]} />,
    );
    expect(html).toContain("/lessons/day0-what-is-programming");
    expect(html).toContain("まず解説を読もう: 『プログラミングって何？』");
    expect(html).not.toContain("/lessons/day1-html");
    expect(html).toContain("/assignments/html-01-heading");
  });

  it("前に解説が無ければ、課題の解説を案内する", () => {
    const html = renderToStaticMarkup(
      <TodayTask userId="u1" assignment={assignment} lesson={day1} earlierLessons={[]} />,
    );
    expect(html).toContain("/lessons/day1-html");
  });

  it("解説が1つも無ければ、課題だけを出す", () => {
    const html = renderToStaticMarkup(
      <TodayTask userId="u1" assignment={assignment} lesson={null} earlierLessons={[]} />,
    );
    expect(html).not.toContain("まず解説を読もう");
    expect(html).toContain("/assignments/html-01-heading");
  });
});
