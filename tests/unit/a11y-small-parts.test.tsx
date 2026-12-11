import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/use-lesson-read", () => ({ useLessonRead: () => ({ read: true }) }));
vi.mock("@/app/development/actions", () => ({ enterDevelopment: vi.fn() }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, useActionState: () => [null, () => {}, true] };
});

import { ExportButton } from "@/app/portfolio/export-button";
import { EnterForm } from "@/app/development/start/enter-form";
import { LessonReadBadge } from "@/app/assignments/lesson-read-badge";
import { LessonMarkdown } from "@/app/lessons/_components/lesson-markdown";

describe("小さな部品の読み上げと文言", () => {
  it("書き出しのボタンは「ファイルに書き出す」", () => {
    const html = renderToStaticMarkup(<ExportButton markdown="# x" />);
    expect(html).toMatch(/<button[^>]*>ファイルに書き出す<\/button>/);
  });

  it("開発期へ進むボタンは、待っている間は文字が変わる", () => {
    const html = renderToStaticMarkup(<EnterForm />);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>進んでいます…<\/button>/);
  });

  it("読んだ印は、見えない文字で「読みました」と読ませる", () => {
    const html = renderToStaticMarkup(<LessonReadBadge userId="u1" lessonId="day1" />);
    expect(html).not.toContain("aria-label");
    expect(html).toContain('<span aria-hidden="true">✓</span>');
    expect(html).toContain('<span class="sr-only">読みました</span>');
  });

  it("動かせる例のタブとパネルが id で結びつき、例が2つあっても id が重ならない", () => {
    const body = "```try\n--- html\n<p>a</p>\n--- js\nconsole.log(1)\n```\n\n```try-js\nconsole.log(2)\n```";
    const html = renderToStaticMarkup(<LessonMarkdown body={body} />);
    const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);
    const panels = [...html.matchAll(/<div[^>]*role="tabpanel"[^>]*>/g)].map((m) => m[0]);
    expect(tabs).toHaveLength(3);
    expect(panels).toHaveLength(3);
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    tabs.forEach((tab, i) => {
      const tabId = tab.match(/ id="([^"]+)"/)?.[1];
      const controls = tab.match(/aria-controls="([^"]+)"/)?.[1];
      expect(tabId).toBeTruthy();
      expect(panels[i]).toContain(`id="${controls}"`);
      expect(panels[i]).toContain(`aria-labelledby="${tabId}"`);
    });
  });
});
