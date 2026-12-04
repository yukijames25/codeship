import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { runCommand, type SimDeps, type SimRun } from "../../../scripts/sim/app";
import { loadSimContent, type SimContent } from "../../../scripts/sim/content";
import { formatLesson, lessonView } from "../../../scripts/sim/lesson-text";
import { readJsonl } from "../../../scripts/sim/state";
import type { Lesson } from "../../../src/lib/content/lesson";
import { buildCourse } from "../../../src/lib/course";
import { EMPTY_RUN_RESULT } from "../../../src/lib/runner/srcdoc";

// 解説を節ごとに出すこと（目次・節・流し読みの上限）と、run・try を先にさせる関所

const FIXTURE_ROOT = fileURLToPath(new URL("./fixtures", import.meta.url));
const base = loadSimContent(FIXTURE_ROOT);

const MULTI_BODY = [
  "はじめの文です。",
  "",
  "## 一つ目の節",
  "",
  "一つ目の説明です。",
  "",
  "```try-js",
  'console.log("a");',
  "```",
  "",
  "## 二つ目の節",
  "",
  "二つ目の説明です。",
  "",
  "```css",
  "p { color: red; }",
  "```",
  "",
  "### 小見出し",
  "",
  "```try-js",
  'console.log("b");',
  "```",
  "",
  "```try-js",
  'console.log("c");',
  "```",
  "",
  "## 三つ目の節",
  "",
  "三つ目の説明です。",
].join("\n");

const multi: Lesson = {
  id: "day3-multi",
  title: "節の多い話",
  day: 3,
  order: 0,
  summary: "節の多い話の要約",
  body: MULTI_BODY,
} as Lesson;

const day3Assignment = { ...base.assignments.find((a) => a.id === "fx-02-color")!, id: "fx-03-multi", day: 3 };
const lessons = [...base.lessons, multi];
const assignments = [...base.assignments, day3Assignment];
const content: SimContent = { lessons, assignments, course: buildCourse(assignments, lessons) };

const tmpDirs: string[] = [];
function makeDeps(persona: string | null): { deps: SimDeps; work: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sim-gate-"));
  tmpDirs.push(root);
  const work = path.join(root, "work");
  fs.mkdirSync(work);
  const run: SimRun = async () => ({ ...EMPTY_RUN_RESULT, logs: ["ok"] });
  return {
    work,
    deps: {
      content,
      stateDir: path.join(root, "sim-runs", "r", persona ?? "manual"),
      callerCwd: work,
      workDir: work,
      persona,
      now: () => new Date("2026-12-04T03:00:00Z"),
      withRunner: (fn) => fn(run),
    },
  };
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

interface CommandRecord {
  argv: string[];
  exitCode: number;
  refused?: string;
}
const commands = (deps: SimDeps) => readJsonl<CommandRecord>(path.join(deps.stateDir, "commands.jsonl"));

describe("lessonView", () => {
  const view = lessonView(multi);
  it("## の見出しごとに節に分け、節ごとの「動かしてみる」の番号を全文と同じに数える", () => {
    expect(view.sections.map((s) => s.heading)).toEqual(["一つ目の節", "二つ目の節", "三つ目の節"]);
    expect(view.sections.map((s) => s.tries)).toEqual([[1], [2, 3], []]);
    expect(view.intro).toBe("はじめの文です。");
  });
  it("はじめの文と節をつなげると、全文表示と同じになる", () => {
    const full = formatLesson(multi, content);
    const joined = [view.intro, ...view.sections.map((s) => s.text)].join("\n\n");
    expect(full).toContain(joined);
  });
  it("節のコードは、コードの囲みと「動かしてみる」だけ", () => {
    const code = view.sections[1].code;
    expect(code).toContain("p { color: red; }");
    expect(code).toContain("【動かしてみる 2】（sim try day3-multi 2）");
    expect(code).toContain("【動かしてみる 3】（sim try day3-multi 3）");
    expect(code).not.toContain("二つ目の説明です。");
    expect(code).not.toContain("小見出し");
  });
});

describe("sim lesson（目次と節）", () => {
  it("名前だけなら目次: 節の番号と見出し、動かしてみるの番号。本文は出さない", async () => {
    const { deps } = makeDeps("literal");
    const r = await runCommand(["lesson", "day3-multi"], deps);
    expect(r.exitCode).toBe(0);
    expect(r.output).toContain("1. 一つ目の節（動かしてみる 1）");
    expect(r.output).toContain("2. 二つ目の節（動かしてみる 2・3）");
    expect(r.output).toContain("3. 三つ目の節\n");
    expect(r.output).toContain("sim lesson day3-multi 1");
    expect(r.output).toContain("はじめの文です。");
    expect(r.output).not.toContain("一つ目の説明です。");
    expect(r.output).not.toContain("p { color: red; }");
  });
  it("節の番号で、その節の本文を出す。番号は全文と同じ", async () => {
    const { deps } = makeDeps("literal");
    const r = await runCommand(["lesson", "day3-multi", "2"], deps);
    expect(r.exitCode).toBe(0);
    expect(r.output).toContain("■ 二つ目の節");
    expect(r.output).toContain("二つ目の説明です。");
    expect(r.output).toContain("【動かしてみる 2】（sim try day3-multi 2）");
    expect(r.output).not.toContain("一つ目の説明です。");
    expect(r.output).toContain("→ sim lesson day3-multi 3");
    const last = await runCommand(["lesson", "day3-multi", "3"], deps);
    expect(last.output).toMatch(/→ sim (lesson|assignment) \S+\n$/);
  });
  it("節の番号が範囲外・数字でないなら exit 1 で、目次の命令を出す", async () => {
    const { deps } = makeDeps("literal");
    for (const bad of ["0", "4", "x", "２"]) {
      const r = await runCommand(["lesson", "day3-multi", bad], deps);
      expect(r.exitCode, bad).toBe(1);
      expect(r.output).toContain("この解説の節は 1〜3 番です");
      expect(r.output).toContain("sim lesson day3-multi");
    }
  });
  it("all は SIM_PERSONA が無いとき（監督・メンター）だけ全文", async () => {
    const manual = makeDeps(null).deps;
    const r = await runCommand(["lesson", "day3-multi", "all"], manual);
    expect(r.exitCode).toBe(0);
    expect(r.output).toBe(formatLesson(multi, content));
    const learner = makeDeps("literal").deps;
    const r2 = await runCommand(["lesson", "day3-multi", "all"], learner);
    expect(r2.exitCode).toBe(1);
    expect(r2.output).not.toContain("一つ目の説明です。");
  });
});

describe("skimmer は本文を1節まで", () => {
  it("目次にコードも出す", async () => {
    const { deps } = makeDeps("skimmer");
    const r = await runCommand(["lesson", "day3-multi"], deps);
    expect(r.output).toContain("p { color: red; }");
    expect(r.output).toContain("【動かしてみる 3】（sim try day3-multi 3）");
    expect(r.output).not.toContain("二つ目の説明です。");
  });
  it("1節目は読める。同じ節はもう一度読める。2節目は断り、commands.jsonl に残す", async () => {
    const { deps } = makeDeps("skimmer");
    expect((await runCommand(["lesson", "day3-multi", "2"], deps)).exitCode).toBe(0);
    expect((await runCommand(["lesson", "day3-multi", "2"], deps)).exitCode).toBe(0);
    const r = await runCommand(["lesson", "day3-multi", "1"], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain("この解説は、もう読み飛ばしました（目次とコードは見られます）");
    expect(r.output).toContain("sim lesson day3-multi\n");
    expect(r.output).not.toContain("一つ目の説明です。");
    expect(commands(deps).at(-1)).toMatchObject({ exitCode: 1, refused: "skim-limit" });
    // 別の解説は、また1節読める
    expect((await runCommand(["lesson", "day2-style", "1"], deps)).exitCode).toBe(0);
  });
  it("skimmer 以外は、何節でも読める", async () => {
    const { deps } = makeDeps("literal");
    for (const n of ["1", "2", "3"]) expect((await runCommand(["lesson", "day3-multi", n], deps)).exitCode).toBe(0);
  });
});

describe("submit は、同じ中身で run をしてから", () => {
  function write(work: string, dir: string, js: string) {
    fs.mkdirSync(path.join(work, dir), { recursive: true });
    fs.writeFileSync(path.join(work, dir, "html"), "<h1>やあ</h1>");
    fs.writeFileSync(path.join(work, dir, "js"), js);
  }
  it("run の前は断り、次の命令を出す。run のあとは通る。書きかえたら、また断る", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, "a", "");
    const r1 = await runCommand(["submit", "fx-01-heading", "a"], deps);
    expect(r1.exitCode).toBe(1);
    expect(r1.output).toContain("提出の前に、sim run fx-01-heading a で実行結果を確かめましょう");
    expect(commands(deps).at(-1)).toMatchObject({ refused: "submit-before-run" });
    expect(fs.existsSync(path.join(deps.stateDir, "submissions.jsonl"))).toBe(false);

    expect((await runCommand(["run", "fx-01-heading", "a"], deps)).exitCode).toBe(0);
    expect((await runCommand(["submit", "fx-01-heading", "a"], deps)).exitCode).toBe(0);

    write(work, "a", "console.log(1);");
    expect((await runCommand(["submit", "fx-01-heading", "a"], deps)).exitCode).toBe(1);
  });
  it("別のフォルダでも、中身が同じなら通る。別の課題の run は数えない", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, "a", "");
    write(work, "b", "");
    await runCommand(["run", "fx-01-heading", "a"], deps);
    expect((await runCommand(["submit", "fx-01-heading", "b"], deps)).exitCode).toBe(0);
    await runCommand(["run", "fx-09-extra", "a"], deps);
    write(work, "c", "x");
    await runCommand(["run", "fx-09-extra", "c"], deps);
    expect((await runCommand(["submit", "fx-01-heading", "c"], deps)).exitCode).toBe(1);
  });
  it("考察（reflection.txt）だけを書きかえても、run はやり直さなくてよい", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, "a", "");
    await runCommand(["run", "fx-01-heading", "a"], deps);
    fs.writeFileSync(path.join(work, "a", "reflection.txt"), "考えたこと");
    expect((await runCommand(["submit", "fx-01-heading", "a"], deps)).exitCode).toBe(0);
  });
  it("SIM_PERSONA が無いとき（手で使うとき）は断らない", async () => {
    const { deps, work } = makeDeps(null);
    write(work, "a", "");
    expect((await runCommand(["submit", "fx-01-heading", "a"], deps)).exitCode).toBe(0);
  });
});

describe("assignment は、その日の解説で try をしてから", () => {
  it("try の前は断り、その日の解説の try の命令を出す。try のあとは開ける", async () => {
    const { deps, work } = makeDeps("literal");
    const r = await runCommand(["assignment", "fx-02-color"], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain("sim try day2-style 1");
    expect(commands(deps).at(-1)).toMatchObject({ refused: "assignment-before-try" });
    expect(fs.existsSync(path.join(work, "fx-02-color"))).toBe(false);

    expect((await runCommand(["try", "day2-style", "2"], deps)).exitCode).toBe(0);
    expect((await runCommand(["assignment", "fx-02-color"], deps)).exitCode).toBe(0);
  });
  it("別の日の解説の try は数えない", async () => {
    const { deps } = makeDeps("literal");
    await runCommand(["try", "day3-multi", "1"], deps);
    expect((await runCommand(["assignment", "fx-02-color"], deps)).exitCode).toBe(1);
  });
  it("その日の解説に「動かしてみる」が無ければ断らない", async () => {
    const { deps } = makeDeps("literal");
    expect((await runCommand(["assignment", "fx-01-heading"], deps)).exitCode).toBe(0);
  });
  it("SIM_PERSONA が無いとき（監督・メンター）は断らない", async () => {
    const { deps } = makeDeps(null);
    expect((await runCommand(["assignment", "fx-02-color"], deps)).exitCode).toBe(0);
  });
});

describe("学習者は、作業用のフォルダの外を指す引数を使えない", () => {
  it(".. を含む引数も、名前を出さずに断る", async () => {
    const { deps } = makeDeps("literal");
    for (const a of ["../../home/user/codeship/AGENTS.md", "..", "a/../../b"]) {
      const r = await runCommand(["lesson", a], deps);
      expect(r.exitCode, a).toBe(1);
      expect(r.output, a).not.toContain("codeship");
      expect(r.output, a).not.toContain("a/");
      expect(r.output, a).toContain(".. を含む名前");
    }
    expect((await runCommand(["lesson", "day2-style", "1"], deps)).exitCode).toBe(0);
  });
  it("/ から始まる引数は、名前を出さずに断る（* でリポジトリのファイル名が見えないように）", async () => {
    const { deps } = makeDeps("literal");
    const r = await runCommand(["lesson", "/home/user/codeship/AGENTS.md", "/home/user/codeship/package.json"], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).not.toContain("codeship");
    expect(r.output).toContain("sim course");
    const manual = makeDeps(null).deps;
    expect((await runCommand(["lesson", "/x"], manual)).output).toContain("/x");
  });
});
