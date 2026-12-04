import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { runCommand, type SimDeps } from "../../../scripts/sim/app";
import { loadSimContent } from "../../../scripts/sim/content";
import { codeFrame, extractTryExamples, formatLesson, lessonView, markdownToText } from "../../../scripts/sim/lesson-text";
import { readState } from "../../../scripts/sim/state";
import { loadAllLessons } from "../../../src/lib/content/lesson";

const FIXTURE_ROOT = fileURLToPath(new URL("./fixtures", import.meta.url));
const content = loadSimContent(FIXTURE_ROOT);

const tmpDirs: string[] = [];
function makeDeps(): SimDeps {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "sim-state-"));
  tmpDirs.push(stateDir);
  return {
    content,
    stateDir,
    callerCwd: stateDir,
    workDir: null,
    now: () => new Date("2026-12-04T00:00:00Z"),
    withRunner: () => Promise.reject(new Error("runner not used in this test")),
  };
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const BODY = [
  "```try",
  "--- html",
  "<p>a</p>",
  "--- js",
  "console.log(1);",
  "```",
  "",
  "```try-css",
  "p { color: red; }",
  "```",
  "",
  "    ```try-js",
  "    console.log(2);",
  "    ```",
  "",
  "```js",
  "const x = 1;",
  "```",
].join("\n");

describe("extractTryExamples", () => {
  it("検証される try の囲みだけを、本文の順に返す", () => {
    const ex = extractTryExamples(BODY);
    expect(ex).toHaveLength(2);
    expect(ex[0].html).toBe("<p>a</p>");
    expect(ex[0].js).toBe("console.log(1);");
    expect(ex[1].css).toBe("p { color: red; }");
  });
});

describe("codeFrame", () => {
  it("ここから/ここまでで囲む", () => {
    expect(codeFrame("a\nb")).toBe("----- コードここから -----\na\nb\n----- コードここまで -----");
  });
});

describe("markdownToText", () => {
  it("lessonId なしでは try も ふつうのコード", () => {
    const out = markdownToText(BODY);
    expect(out).not.toContain("【動かしてみる");
    expect(out).toContain("console.log(1);");
  });
});

describe("formatLesson (fixture)", () => {
  const lesson = content.lessons.find((l) => l.id === "day2-style")!;
  const out = formatLesson(lesson, content);
  it("番号つきの例・見出し・表の行", () => {
    expect(out).toContain("【動かしてみる 1】（sim try day2-style 1）");
    expect(out).toContain("【動かしてみる 2】（sim try day2-style 2）");
    expect(out).toContain("HTML タブ:");
    expect(out).toContain("CSS タブ:");
    expect(out).toContain("JS タブ:");
    expect(out).toContain("■ ");
    expect(out).toContain("全角（コードでは使えない） | 半角（コードで使う）");
    expect(out).toContain("・一つ目");
    expect(out).toContain("1. はじめ");
    expect(out).toContain("2. つぎ");
    expect(out).toContain("字下げのコード");
    expect(out).not.toContain("**");
    expect(out).not.toContain("`");
  });
  it("見出しと、次へのリンク", () => {
    expect(out.startsWith("2日目の解説\n")).toBe(true);
    expect(out).toContain("色の話");
    expect(out).toMatch(/→ sim (lesson|assignment) \S+\n$/);
  });
  it("次がないときは 課題一覧へ → sim course", () => {
    const last = content.lessons.find((l) => l.id === "day9-extra")!;
    const text = formatLesson(last, { ...content, course: [] });
    expect(text).toContain("課題一覧へ  → sim course");
  });
});

describe("real lessons", () => {
  it("【動かしてみる の数が extractTryExamples と一致する", () => {
    const lessons = loadAllLessons();
    expect(lessons.length).toBeGreaterThan(0);
    const real = loadSimContent();
    for (const l of lessons) {
      const text = formatLesson(l, real);
      const n = (text.match(/^【動かしてみる/gm) ?? []).length;
      expect(n, l.id).toBe(extractTryExamples(l.body).length);
    }
  });
  it("節に分けても、つなげると全文と同じ。「動かしてみる」の番号も全文と同じところにある", () => {
    const real = loadSimContent();
    for (const l of real.lessons) {
      const view = lessonView(l);
      const full = markdownToText(l.body, { lessonId: l.id });
      const joined = [view.intro, ...view.sections.map((s) => s.text)].filter((t) => t !== "").join("\n\n");
      expect(joined, l.id).toBe(full);
      expect(view.sections.length, l.id).toBe((l.body.match(/^## /gm) ?? []).length);
      const tries = [...view.intro.matchAll(/^【動かしてみる (\d+)】/gm)].map((m) => Number(m[1]));
      for (const s of view.sections) {
        const inText = [...s.text.matchAll(/^【動かしてみる (\d+)】/gm)].map((m) => Number(m[1]));
        expect(s.tries, `${l.id} ${s.heading}`).toEqual(inText);
        tries.push(...inText);
      }
      expect(tries, l.id).toEqual(extractTryExamples(l.body).map((_, i) => i + 1));
    }
  });
});

describe("lesson command", () => {
  it("表示すると読んだことになる", async () => {
    const deps = makeDeps();
    const r = await runCommand(["lesson", "day2-style"], deps);
    expect(r.exitCode).toBe(0);
    expect(readState(deps.stateDir).readLessons).toContain("day2-style");
  });
  it("知らない名前は exit 1", async () => {
    const deps = makeDeps();
    const r = await runCommand(["lesson", "nope"], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain("解説「nope」は見つかりません");
    const r2 = await runCommand(["lesson"], deps);
    expect(r2.exitCode).toBe(1);
  });
});
