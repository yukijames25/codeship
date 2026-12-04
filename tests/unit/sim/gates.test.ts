import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { PASS_ALPHABET, depsFromEnv, randomPass, runCommand, submissionsFile, type SimDeps, type SimRun } from "../../../scripts/sim/app";
import { BUSY_STALE_MS, SAME_TURN_MESSAGE, SAME_TURN_MS } from "../../../scripts/sim/same-turn";
import { loadSimContent, type SimContent } from "../../../scripts/sim/content";
import { formatLesson, lessonView } from "../../../scripts/sim/lesson-text";
import { IME_PERSONA, injectImeCss, isSlipKey, type InjectedMistake } from "../../../scripts/sim/inject";
import { readJsonl, readState } from "../../../scripts/sim/state";
import type { Lesson } from "../../../src/lib/content/lesson";
import { buildCourse } from "../../../src/lib/course";
import type { OperationFacts } from "../../../scripts/sim/operate";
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
/** 偽の runner に渡った、画面の画像の出力先 */
const shots: (string | undefined)[] = [];
/** 偽の runner に渡った中身 */
const ranFiles: { html: string; css: string; js: string }[] = [];
/** 偽の runner が呼ぶ onOperations の事実（null なら呼ばない） */
let fakeFacts: OperationFacts | null = null;
/** 偽の runner が呼ぶ onOperateError の文（null なら呼ばない） */
let fakeOperateError: string | null = null;
/** 偽の runner に渡った onOperations があったか */
const gotOnOperations: boolean[] = [];
/** 合言葉は、この順に出る（足りなくなったら p9 など） */
const PASSES = ["aaa", "bbb", "ccc", "ddd", "eee", "fff", "ggg", "hhh"];
function makeDeps(
  persona: string | null,
  opts: { shellKey?: string | null; content?: SimContent; calledAt?: number | null } = {},
): { deps: SimDeps; work: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sim-gate-"));
  tmpDirs.push(root);
  const work = path.join(root, "work");
  fs.mkdirSync(work);
  const run: SimRun = async (f, _a, o) => {
    shots.push(o?.screenshot);
    gotOnOperations.push(o?.onOperations !== undefined);
    if (fakeFacts) o?.onOperations?.(fakeFacts);
    if (fakeOperateError !== null) o?.onOperateError?.(fakeOperateError);
    ranFiles.push({ html: f.html, css: f.css, js: f.js });
    return { ...EMPTY_RUN_RESULT, logs: ["ok"] };
  };
  let passIndex = 0;
  return {
    work,
    deps: {
      content: opts.content ?? content,
      stateDir: path.join(root, "sim-runs", "r", persona ?? "manual"),
      callerCwd: work,
      workDir: work,
      persona,
      now: () => new Date("2026-12-04T03:00:00Z"),
      withRunner: (fn) => fn(run),
      newPass: () => PASSES[passIndex++] ?? `p${passIndex}`,
      shellKey: opts.shellKey ?? null,
      calledAt: opts.calledAt ?? null,
    },
  };
}
const NOW = Date.parse("2026-12-04T03:00:00Z");
const lastLine = (out: string) => out.trimEnd().split("\n").at(-1)!;
/** 最後の行の「次の命令を打ちます: sim …」の、sim のあとの引数 */
function nextArgv(out: string): string[] {
  const m = /次の命令を打ちます: sim (.+)$/.exec(lastLine(out));
  if (!m) throw new Error(`次の命令がありません: ${lastLine(out)}`);
  return m[1].split(" ");
}
/** 最後の行の合言葉（最後の語） */
const passOf = (out: string) => lastLine(out).split(" ").at(-1)!;
afterEach(() => {
  shots.length = 0;
  gotOnOperations.length = 0;
  fakeFacts = null;
  fakeOperateError = null;
  ranFiles.length = 0;
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

interface CommandRecord {
  argv: string[];
  exitCode: number;
  refused?: string;
  injected?: InjectedMistake[];
  fixed?: string[];
  gapMs?: number;
  operateError?: string;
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
    expect(last.output).toMatch(/→ (sim (lesson|assignment) \S+|まず sim try \S+ 1 を打ちます.*)\n$/);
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
  it("目次のコードは、はじめの3行まで。残りの行数を1行で出す。3行以下は全部出す", async () => {
    const long = ["L1", "L2", "L3", "L4", "L5"].join("\n");
    const body = ["## 長い節", "", "```js", long, "```", "", "## 短い節", "", "```js", "S1\nS2\nS3", "```"].join("\n");
    const lesson = { ...multi, id: "day3-long", body } as Lesson;
    const c: SimContent = { ...content, lessons: [...lessons, lesson] };
    c.course = buildCourse(assignments, c.lessons);
    for (const [persona, withCode] of [["skimmer", true], ["literal", false]] as const) {
      const { deps } = makeDeps(persona);
      const r = await runCommand(["lesson", "day3-long"], { ...deps, content: c });
      expect(r.exitCode).toBe(0);
      if (withCode) {
        expect(r.output).toContain("L1\nL2\nL3\n----- コードここまで -----\n…（あと 2 行。続きは節の本文にあります）");
        expect(r.output).not.toContain("L4");
        expect(r.output).not.toContain("L5");
        expect(r.output).toContain("S1\nS2\nS3\n----- コードここまで -----");
        expect(r.output.match(/…（あと/g)).toHaveLength(1);
      } else {
        expect(r.output).not.toContain("L1");
        expect(r.output).not.toContain("…（あと");
      }
    }
  });
  it("節の本文は、コードを全部出す", async () => {
    const long = ["L1", "L2", "L3", "L4", "L5"].join("\n");
    const lesson = { ...multi, id: "day3-long", body: ["## 長い節", "", "```js", long, "```"].join("\n") } as Lesson;
    const c: SimContent = { ...content, lessons: [...lessons, lesson] };
    c.course = buildCourse(assignments, c.lessons);
    const { deps } = makeDeps("skimmer");
    const r = await runCommand(["lesson", "day3-long", "1"], { ...deps, content: c });
    expect(r.output).toContain(long);
    expect(r.output).not.toContain("…（あと");
  });
  it("1節目は読める。同じ節はもう一度読める。2節目は断り、commands.jsonl に残す", async () => {
    const { deps } = makeDeps("skimmer");
    expect((await runCommand(["lesson", "day3-multi", "2"], deps)).exitCode).toBe(0);
    expect((await runCommand(["lesson", "day3-multi", "2"], deps)).exitCode).toBe(0);
    const r = await runCommand(["lesson", "day3-multi", "1"], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain("この解説は、もう読み飛ばしました（目次とコードのはじめは見られます）");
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

    const ran = await runCommand(["run", "fx-01-heading", "a"], deps);
    expect(ran.exitCode).toBe(0);
    expect((await runCommand(["submit", "fx-01-heading", "a", passOf(ran.output)], deps)).exitCode).toBe(0);

    write(work, "a", "console.log(1);");
    const r2 = await runCommand(["submit", "fx-01-heading", "a", passOf(ran.output)], deps);
    expect(r2.exitCode).toBe(1);
    expect(commands(deps).at(-1)).toMatchObject({ refused: "submit-before-run" });
  });
  it("別のフォルダでも、中身が同じなら通る。別の課題の run は数えない", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, "a", "");
    const ran = await runCommand(["run", "fx-01-heading", "a"], deps);
    // run で入ったうっかりごと、同じ中身を別のフォルダに写す
    fs.cpSync(path.join(work, "a"), path.join(work, "b"), { recursive: true });
    expect((await runCommand(["submit", "fx-01-heading", "b", passOf(ran.output)], deps)).exitCode).toBe(0);
    await runCommand(["run", "fx-09-extra", "a"], deps);
    write(work, "c", "x");
    await runCommand(["run", "fx-09-extra", "c"], deps);
    expect((await runCommand(["submit", "fx-01-heading", "c", passOf(ran.output)], deps)).exitCode).toBe(1);
  });
  it("考察（reflection.txt）だけを書きかえても、run はやり直さなくてよい", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, "a", "");
    const ran = await runCommand(["run", "fx-01-heading", "a"], deps);
    fs.writeFileSync(path.join(work, "a", "reflection.txt"), "考えたこと");
    expect((await runCommand(["submit", "fx-01-heading", "a", passOf(ran.output)], deps)).exitCode).toBe(0);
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

    const tried = await runCommand(["try", "day2-style", "2"], deps);
    expect(tried.exitCode).toBe(0);
    expect((await runCommand(["assignment", "fx-02-color", passOf(tried.output)], deps)).exitCode).toBe(0);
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

describe("合言葉: try・run の出力の最後の命令を打たないと、assignment・submit は開かない", () => {
  function write(work: string, dir: string, html: string) {
    fs.mkdirSync(path.join(work, dir), { recursive: true });
    fs.writeFileSync(path.join(work, dir, "html"), html);
  }

  it("try の出力の最後に、合言葉つきの assignment の命令が出る", async () => {
    const { deps } = makeDeps("literal");
    const out = (await runCommand(["try", "day3-multi", "1"], deps)).output;
    expect(lastLine(out)).toBe("課題を開くには、次の命令を打ちます: sim assignment fx-03-multi aaa");
  });

  it("その日の課題がぜんぶ満点なら、try は合言葉と命令の形だけを出す", async () => {
    const { deps, work } = makeDeps("literal");
    const tried = await runCommand(["try", "day2-style", "1"], deps);
    expect((await runCommand(nextArgv(tried.output), deps)).exitCode).toBe(0);
    write(work, "fx-02-color", "<h1>やあ</h1>");
    const ran = await runCommand(["run", "fx-02-color", "fx-02-color"], deps);
    const sub = await runCommand(nextArgv(ran.output), deps);
    expect(sub.output.split("\n")[0]).toBe("10/10点");
    const again = await runCommand(["try", "day2-style", "1"], deps);
    expect(lastLine(again.output)).toBe("課題を開くときの合言葉: ccc（sim assignment <課題の名前> ccc）");
  });

  it("その日の課題が2つあるとき、try は提出のまだ無い課題を勧め、ほかの課題も同じ合言葉で開けると伝える", async () => {
    // 5日目の js-02（部分点）と js-03（未提出）の形
    const second = { ...day3Assignment, id: "fx-03-second" };
    const two = [...assignments, second];
    const twoContent: SimContent = { lessons, assignments: two, course: buildCourse(two, lessons) };
    const { deps } = makeDeps("literal", { content: twoContent });
    fs.mkdirSync(deps.stateDir, { recursive: true });
    const partial = { assignmentId: "fx-03-multi", result: { score: 3, status: "partial" } };
    fs.writeFileSync(path.join(deps.stateDir, "submissions.jsonl"), `${JSON.stringify(partial)}\n`);
    const out = (await runCommand(["try", "day3-multi", "1"], deps)).output;
    expect(lastLine(out)).toBe("課題を開くには、次の命令を打ちます: sim assignment fx-03-second aaa");
    expect(out).toContain("同じ合言葉で、この日のほかの課題も開けます: sim assignment fx-03-multi aaa\n");
    // 同じ合言葉で、勧めなかった課題も開ける
    expect((await runCommand(["assignment", "fx-03-multi", "aaa"], deps)).exitCode).toBe(0);
  });

  it("その日の課題がぜんぶ提出ずみなら、try は最初の満点でない課題を勧める", async () => {
    const second = { ...day3Assignment, id: "fx-03-second" };
    const two = [...assignments, second];
    const twoContent: SimContent = { lessons, assignments: two, course: buildCourse(two, lessons) };
    const { deps } = makeDeps("literal", { content: twoContent });
    fs.mkdirSync(deps.stateDir, { recursive: true });
    const rows = [
      { assignmentId: "fx-03-multi", result: { score: day3Assignment.points, status: "passed" } },
      { assignmentId: "fx-03-second", result: { score: 1, status: "partial" } },
    ];
    fs.writeFileSync(path.join(deps.stateDir, "submissions.jsonl"), rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
    const out = (await runCommand(["try", "day3-multi", "1"], deps)).output;
    expect(lastLine(out)).toBe("課題を開くには、次の命令を打ちます: sim assignment fx-03-second aaa");
  });

  it("合言葉なし・古い合言葉の assignment は断る。新しい合言葉なら開ける", async () => {
    const { deps, work } = makeDeps("literal");
    await runCommand(["try", "day3-multi", "1"], deps);
    const none = await runCommand(["assignment", "fx-03-multi"], deps);
    expect(none.exitCode).toBe(1);
    expect(none.output).toContain("課題を開くには、合言葉が要ります。合言葉は、sim try の結果の最後に出ます。");
    expect(lastLine(none.output)).toBe("次の命令を打ちます: sim try day3-multi 1");
    expect(commands(deps).at(-1)).toMatchObject({ refused: "assignment-pass" });

    await runCommand(["try", "day3-multi", "2"], deps);
    const stale = await runCommand(["assignment", "fx-03-multi", "aaa"], deps);
    expect(stale.exitCode).toBe(1);
    expect(stale.output).toContain(
      "この合言葉は古いか、ちがいます。いちばん新しい sim try の結果の最後に出た命令を、そのまま打ちます。",
    );
    expect(lastLine(stale.output)).toBe("次の命令を打ちます: sim try day3-multi 1");
    expect(commands(deps).at(-1)).toMatchObject({ refused: "assignment-pass" });
    expect(fs.existsSync(path.join(work, "fx-03-multi"))).toBe(false);

    expect((await runCommand(["assignment", "fx-03-multi", "bbb"], deps)).exitCode).toBe(0);
    // 使っても消えない
    expect((await runCommand(["assignment", "fx-03-multi", "bbb"], deps)).exitCode).toBe(0);
  });

  it("assignment の出力は sim run <id> <id> で終わる（監督も同じ）", async () => {
    for (const persona of ["literal", null]) {
      const { deps } = makeDeps(persona);
      if (persona) await runCommand(["try", "day3-multi", "1"], deps);
      const r = await runCommand(["assignment", "fx-03-multi", ...(persona ? ["aaa"] : [])], deps);
      expect(r.exitCode).toBe(0);
      expect(lastLine(r.output)).toBe("書いたら、次の命令で動かします: sim run fx-03-multi fx-03-multi");
    }
  });

  it("run の出力の最後に、合言葉つきの submit の命令が出る。合言葉なし・古い合言葉の submit は断る", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, "a", "<h1>やあ</h1>");
    const ran = await runCommand(["run", "fx-01-heading", "a"], deps);
    expect(lastLine(ran.output)).toBe("提出するには、次の命令を打ちます: sim submit fx-01-heading a aaa");

    const none = await runCommand(["submit", "fx-01-heading", "a"], deps);
    expect(none.exitCode).toBe(1);
    expect(none.output).toContain("提出するには、合言葉が要ります。合言葉は、sim run の結果の最後に出ます。");
    expect(lastLine(none.output)).toBe("次の命令を打ちます: sim run fx-01-heading a");
    expect(commands(deps).at(-1)).toMatchObject({ refused: "submit-pass" });

    await runCommand(["run", "fx-01-heading", "a"], deps);
    const stale = await runCommand(["submit", "fx-01-heading", "a", "aaa"], deps);
    expect(stale.exitCode).toBe(1);
    expect(stale.output).toContain(
      "この合言葉は古いか、ちがいます。いちばん新しい sim run の結果の最後に出た命令を、そのまま打ちます。",
    );
    expect(lastLine(stale.output)).toBe("次の命令を打ちます: sim run fx-01-heading a");
    expect(commands(deps).at(-1)).toMatchObject({ refused: "submit-pass" });
    expect(fs.existsSync(path.join(deps.stateDir, "submissions.jsonl"))).toBe(false);

    expect((await runCommand(["submit", "fx-01-heading", "a", "bbb"], deps)).exitCode).toBe(0);
  });

  it("別の課題の run の合言葉では、提出できない", async () => {
    const { deps, work } = makeDeps("literal");
    // うっかりの候補が無い中身（別の課題の run で、ファイルが変わらないように）
    write(work, "a", "やあ");
    await runCommand(["run", "fx-01-heading", "a"], deps);
    await runCommand(["run", "fx-09-extra", "a"], deps);
    const r = await runCommand(["submit", "fx-01-heading", "a", "bbb"], deps);
    expect(commands(deps).at(-1)).toMatchObject({ refused: "submit-pass" });
    expect((await runCommand(nextArgv(r.output), deps)).exitCode).toBe(0);
  });

  it("うっかりを入れても、ファイルの更新時刻は変えない（学習者の道具に、書きかえたことを知らせない）", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, "a", "<h1>やあ</h1>\n<p>こんにちは</p>");
    const file = path.join(work, "a", "html");
    const old = new Date("2026-01-02T03:04:05Z");
    fs.utimesSync(file, old, old);
    await runCommand(["run", "fx-01-heading", "a"], deps);
    expect(commands(deps).at(-1)!.injected).toHaveLength(1);
    expect(fs.readFileSync(file, "utf8")).not.toBe("<h1>やあ</h1>\n<p>こんにちは</p>");
    expect(fs.statSync(file).mtimeMs).toBe(old.getTime());
  });

  it("1つのフォルダで2つの課題を run すると、あとの課題のうっかりで中身が変わり、前の課題の提出は断られるが、次の命令で進める", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, "a", "<h1>やあ</h1>\n<p>こんにちは</p>");
    await runCommand(["run", "fx-01-heading", "a"], deps);
    await runCommand(["run", "fx-09-extra", "a"], deps);
    expect(commands(deps).at(-1)!.injected).toHaveLength(1);
    const r = await runCommand(["submit", "fx-01-heading", "a", "aaa"], deps);
    expect(r.exitCode).toBe(1);
    expect(commands(deps).at(-1)).toMatchObject({ refused: "submit-before-run" });
    const rerun = await runCommand(nextArgv(r.output), deps);
    expect(rerun.exitCode).toBe(0);
    // fx-01-heading にはもう入れてあるので、run し直しても中身は変わらず、提出が通る
    expect(commands(deps).at(-1)!.injected).toBeUndefined();
    expect((await runCommand(nextArgv(rerun.output), deps)).exitCode).toBe(0);
  });

  it("考察だけ書きかえた出し直しは、同じ合言葉で通る", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, "a", "<h1>やあ</h1>");
    await runCommand(["run", "fx-01-heading", "a"], deps);
    expect((await runCommand(["submit", "fx-01-heading", "a", "aaa"], deps)).exitCode).toBe(0);
    fs.writeFileSync(path.join(work, "a", "reflection.txt"), "書きなおしました");
    expect((await runCommand(["submit", "fx-01-heading", "a", "aaa"], deps)).exitCode).toBe(0);
  });

  it("同じ shellKey で続けた2回目は same-shell で断り、動かさない。shellKey がちがえば通る", async () => {
    const { deps } = makeDeps("literal", { shellKey: "100:5" });
    expect((await runCommand(["lesson", "day3-multi", "1"], deps)).exitCode).toBe(0);
    const r = await runCommand(["lesson", "day3-multi", "2"], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toBe(
      "sim の命令は、1回に1つだけ打ちます。この命令は動かしませんでした。前の命令の結果を読んでから、この命令だけを、もう一度打ちます。\n" +
        "次の命令を打ちます: sim lesson day3-multi 2\n",
    );
    expect(commands(deps).at(-1)).toMatchObject({ refused: "same-shell" });
    expect(readState(deps.stateDir).sectionsRead["day3-multi"]).toEqual([1]);
    deps.shellKey = "101:9";
    expect((await runCommand(["lesson", "day3-multi", "2"], deps)).exitCode).toBe(0);
    expect(readState(deps.stateDir).sectionsRead["day3-multi"]).toEqual([1, 2]);
  });

  it("同じシェルの断りでも、作業用のフォルダの外を指す引数は出さない", async () => {
    const { deps } = makeDeps("literal", { shellKey: "100:5" });
    await runCommand(["course"], deps);
    const r = await runCommand(["lesson", "/home/user/codeship/AGENTS.md"], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).not.toContain("codeship");
    expect(commands(deps).at(-1)).toMatchObject({ refused: "same-shell" });
  });

  it("randomPass は PASS_ALPHABET の3文字", () => {
    for (let i = 0; i < 50; i++) {
      const p = randomPass();
      expect(p).toHaveLength(3);
      expect([...p].every((c) => PASS_ALPHABET.includes(c))).toBe(true);
    }
  });

  it("shellKey が無いとき・監督のときは、同じシェルの判定をしない", async () => {
    const learner = makeDeps("literal").deps;
    for (let i = 0; i < 2; i++) expect((await runCommand(["course"], learner)).exitCode).toBe(0);
    const supervisor = makeDeps(null, { shellKey: "100:5" }).deps;
    for (let i = 0; i < 2; i++) expect((await runCommand(["course"], supervisor)).exitCode).toBe(0);
  });

  it("断りの文はどれも、そのまま打てる次の命令で終わる", async () => {
    const { deps, work } = makeDeps("literal");
    // 最後の行の命令を打ち、出力の最後にまた命令があれば、それも打つ。どれも exit 0
    async function follow(out: string, kind: string) {
      expect(lastLine(out), kind).toMatch(/^次の命令を打ちます: sim /);
      const next = await runCommand(nextArgv(out), deps);
      expect(next.exitCode, kind).toBe(0);
      return next;
    }
    const kinds = () => commands(deps).at(-1)!.refused;

    // assignment-before-try → try → assignment
    const beforeTry = await runCommand(["assignment", "fx-02-color"], deps);
    expect(kinds()).toBe("assignment-before-try");
    const tried = await follow(beforeTry.output, "assignment-before-try");
    expect((await runCommand(nextArgv(tried.output), deps)).exitCode).toBe(0);
    // assignment-pass（なし・古い）
    for (const extra of [[], ["zzz"]]) {
      const r = await runCommand(["assignment", "fx-02-color", ...extra], deps);
      expect(kinds()).toBe("assignment-pass");
      const t = await follow(r.output, `assignment-pass ${extra.join("")}`);
      expect((await runCommand(nextArgv(t.output), deps)).exitCode).toBe(0);
    }
    // submit-before-run → run → submit
    write(work, "fx-02-color", "<p>まだ</p>");
    const beforeRun = await runCommand(["submit", "fx-02-color", "fx-02-color"], deps);
    expect(kinds()).toBe("submit-before-run");
    const ran = await follow(beforeRun.output, "submit-before-run");
    expect((await runCommand(nextArgv(ran.output), deps)).exitCode).toBe(0);
    // submit-pass（なし・古い）
    for (const extra of [[], ["zzz"]]) {
      const r = await runCommand(["submit", "fx-02-color", "fx-02-color", ...extra], deps);
      expect(kinds()).toBe("submit-pass");
      const rr = await follow(r.output, `submit-pass ${extra.join("")}`);
      expect((await runCommand(nextArgv(rr.output), deps)).exitCode).toBe(0);
    }
    // same-shell
    deps.shellKey = "7:7";
    await runCommand(["course"], deps);
    const same = await runCommand(["try", "day2-style", "1"], deps);
    expect(kinds()).toBe("same-shell");
    deps.shellKey = "8:8";
    await follow(same.output, "same-shell");
  });

  it("監督（persona なし）は合言葉なしで assignment と submit ができ、出力に合言葉の行は無い", async () => {
    const { deps, work } = makeDeps(null);
    const t = await runCommand(["try", "day3-multi", "1"], deps);
    const a = await runCommand(["assignment", "fx-02-color"], deps);
    expect(a.exitCode).toBe(0);
    write(work, "fx-02-color", "<h1>やあ</h1>");
    const r = await runCommand(["run", "fx-02-color", "fx-02-color"], deps);
    const s = await runCommand(["submit", "fx-02-color", "fx-02-color"], deps);
    expect(s.exitCode).toBe(0);
    for (const out of [t.output, a.output, r.output, s.output]) {
      expect(out).not.toContain("合言葉");
      expect(out).not.toContain("aaa");
    }
    expect(r.output).not.toContain("sim submit");
  });
});

describe("sim run は、画面の画像を学習者のフォルダに書かせる", () => {
  it("<フォルダ>/screen.png を runner に渡し、出力に知らせる行を、submit の命令の行より前に出す", async () => {
    const { deps, work } = makeDeps("literal");
    fs.mkdirSync(path.join(work, "fx-01-heading"));
    const r = await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    expect(r.exitCode).toBe(0);
    expect(shots).toEqual([path.join(work, "fx-01-heading", "screen.png")]);
    const lines = r.output.trimEnd().split("\n");
    const notice =
      "画面の画像: fx-01-heading/screen.png（ファイルを読む道具で開くと、実行結果の画面が見られます）";
    expect(lines.indexOf(notice)).toBeGreaterThan(-1);
    expect(lines.indexOf(notice)).toBeLessThan(lines.length - 1);
    expect(lines.at(-1)).toMatch(/^提出するには、次の命令を打ちます: sim submit fx-01-heading fx-01-heading \S+$/);
  });
});

describe("sim run は、操作の結果の節を出す", () => {
  const FACTS: OperationFacts = {
    labels: [{ text: "金額", control: '入力欄（id="price"）' }],
    unlabeled: [],
    numbers: [],
    buttons: [],
  };
  it("節は ■ 出力 のあと、画面の画像の行の前にあり、最後の行は submit の命令のまま", async () => {
    fakeFacts = FACTS;
    const { deps, work } = makeDeps("literal");
    fs.mkdirSync(path.join(work, "fx-01-heading"));
    const r = await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    const lines = r.output.trimEnd().split("\n");
    const i = lines.findIndex((l) => l.startsWith("■ 操作の結果"));
    expect(i).toBeGreaterThan(lines.indexOf("■ 出力"));
    expect(i).toBeLessThan(lines.findIndex((l) => l.startsWith("画面の画像:")));
    expect(lines[i + 1]).toBe('名札『金額』を押すと: 入力欄（id="price"）にカーソルが入ります');
    expect(lines.at(-1)).toMatch(/^提出するには、次の命令を打ちます: sim submit fx-01-heading fx-01-heading \S+$/);
  });
  it("監督（persona なし）にも出す", async () => {
    fakeFacts = FACTS;
    const { deps, work } = makeDeps(null);
    fs.mkdirSync(path.join(work, "fx-01-heading"));
    const r = await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    expect(r.output).toContain("■ 操作の結果");
  });
  it("onOperations が呼ばれなければ節は無い", async () => {
    const { deps, work } = makeDeps("literal");
    fs.mkdirSync(path.join(work, "fx-01-heading"));
    const r = await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    expect(r.output).not.toContain("操作の結果");
  });
  it("操作の試しが失敗したら、節は出さず、エラーは commands.jsonl の operateError にだけ残す", async () => {
    fakeOperateError = "ReferenceError: __name is not defined";
    const { deps, work } = makeDeps("literal");
    fs.mkdirSync(path.join(work, "fx-01-heading"));
    const r = await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    expect(r.exitCode).toBe(0);
    expect(r.output).not.toContain("操作の結果");
    expect(r.output).not.toContain("__name");
    expect(commands(deps).at(-1)!.operateError).toBe("ReferenceError: __name is not defined");
  });
  it("操作の試しが失敗しなければ、commands.jsonl に operateError は無い", async () => {
    fakeFacts = FACTS;
    const { deps, work } = makeDeps("literal");
    fs.mkdirSync(path.join(work, "fx-01-heading"));
    await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    expect(commands(deps).at(-1)).not.toHaveProperty("operateError");
  });
  it("sim try と sim submit では onOperations を渡さない", async () => {
    fakeFacts = FACTS;
    const { deps, work } = makeDeps("literal");
    const tried = await runCommand(["try", "day2-style", "1"], deps);
    expect(tried.exitCode).toBe(0);
    expect(gotOnOperations).toEqual([false]);
    gotOnOperations.length = 0;
    fs.mkdirSync(path.join(work, "fx-02-color"));
    const run = await runCommand(nextArgv(tried.output), deps);
    expect(run.exitCode).toBe(0);
    const ran = await runCommand(["run", "fx-02-color", "fx-02-color"], deps);
    expect(ran.exitCode).toBe(0);
    expect(gotOnOperations).toEqual([true]);
    gotOnOperations.length = 0;
    const submitted = await runCommand(nextArgv(ran.output), deps);
    expect(submitted.exitCode).toBe(0);
    expect(gotOnOperations).toEqual([false]);
    expect(submitted.output).not.toContain("操作の結果");
  });
});

describe("学習者に出す課題への命令は、断られない", () => {
  it("course: その日に「動かしてみる」があれば try の命令を、無ければ assignment の命令を出し、どれもそのまま打てる", async () => {
    const { deps } = makeDeps("literal");
    const out = (await runCommand(["course"], deps)).output;
    expect(out).toContain("  色を付ける　未提出  → まず sim try day2-style 1 を打ちます（課題を開く命令は、その結果の最後に出ます）");
    expect(out).toContain("→ まず sim try day3-multi 1 を打ちます");
    expect(out).not.toContain("sim assignment fx-02-color");
    expect(out).not.toContain("sim assignment fx-03-multi");
    const printed = [...out.matchAll(/→ (?:まず )?sim (\S+ \S+(?: 1)?)/g)].map((m) => m[1].split(" "));
    expect(printed.some(([c, id]) => c === "assignment" && id === "fx-01-heading")).toBe(true);
    for (const argv of printed.filter(([c]) => c !== "lesson")) {
      deps.shellKey = null;
      expect((await runCommand(argv, deps)).exitCode, argv.join(" ")).toBe(0);
    }
  });
  it("lesson の最後の節の「次へ」も、その日に「動かしてみる」があれば try の命令", async () => {
    const { deps } = makeDeps("literal");
    const out = (await runCommand(["lesson", "day3-multi", "3"], deps)).output;
    expect(out).toContain("→ まず sim try day3-multi 1 を打ちます（課題を開く命令は、その結果の最後に出ます）");
    expect(out).not.toContain("sim assignment");
    const toc = (await runCommand(["lesson", "day3-multi"], deps)).output;
    expect(toc).not.toContain("sim assignment");
  });
  it("監督（persona なし）には、今までどおり sim assignment の命令を出す", async () => {
    const { deps } = makeDeps(null);
    expect((await runCommand(["course"], deps)).output).toContain("→ sim assignment fx-02-color");
    expect((await runCommand(["lesson", "day3-multi", "3"], deps)).output).toContain("→ sim assignment fx-03-multi");
  });
  it("フォルダの名前に空白があれば、出す命令では ' で囲み、そのまま打てる", async () => {
    const { deps, work } = makeDeps("literal");
    fs.mkdirSync(path.join(work, "my dir"));
    fs.writeFileSync(path.join(work, "my dir", "html"), "<h1>やあ</h1>");
    const ran = await runCommand(["run", "fx-01-heading", "my dir"], deps);
    expect(lastLine(ran.output)).toBe("提出するには、次の命令を打ちます: sim submit fx-01-heading 'my dir' aaa");
    expect((await runCommand(["submit", "fx-01-heading", "my dir", "aaa"], deps)).exitCode).toBe(0);
  });
});

describe("うっかり: 全ペルソナの sim run に、見えにくいまちがいを1つ入れる", () => {
  const HTML = "<h1>やあ</h1>\n<p>こんにちは</p>\n";
  const CSS = "h1 { color: red; }\np { color: blue; padding: 4px; }\n";
  function write(work: string, f: { html?: string; css?: string; js?: string }) {
    const dir = path.join(work, "fx-01-heading");
    fs.mkdirSync(dir, { recursive: true });
    for (const k of ["html", "css", "js"] as const) fs.writeFileSync(path.join(dir, k), f[k] ?? "");
  }
  const read = (work: string, k: "html" | "css" | "js") => fs.readFileSync(path.join(work, "fx-01-heading", k), "utf8");

  it("literal: 1回目の run で1つ入れて書き戻し、その中身で動かし、commands.jsonl の injected に残す。提出は通る", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, { html: HTML, css: CSS });
    const ran = await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    expect(ran.exitCode).toBe(0);
    const [m] = commands(deps).at(-1)!.injected!;
    expect(commands(deps).at(-1)!.injected).toHaveLength(1);
    expect(isSlipKey(m.key)).toBe(true);
    const now = { html: read(work, "html"), css: read(work, "css"), js: read(work, "js") };
    expect(now.html + now.css).not.toBe(HTML + CSS);
    expect(now[m.file].split("\n")[m.line - 1]).toBe(m.to);
    // 画面の画像を撮る run にも、入れたあとの中身が渡る
    expect(ranFiles.at(-1)).toEqual(now);
    expect(readState(deps.stateDir).slips["fx-01-heading"]).toEqual({
      kind: m.key.split(":")[1].split("#")[0],
      file: m.file,
      key: m.key,
      after: m.to,
      fixed: false,
    });
    const sub = await runCommand(nextArgv(ran.output), deps);
    expect(sub.exitCode).toBe(0);
    expect(commands(deps).at(-1)!.injected).toBeUndefined();
    // 直さずに run をし直しても、もう入れない（中身は変わらない）
    await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    expect(commands(deps).at(-1)!.injected).toBeUndefined();
    expect({ html: read(work, "html"), css: read(work, "css"), js: read(work, "js") }).toEqual(now);
  });

  it("直したら fixed になり、そのあとは入れない", async () => {
    const { deps, work } = makeDeps("skimmer");
    write(work, { html: HTML, css: CSS });
    await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    write(work, { html: HTML, css: CSS });
    await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    expect(commands(deps).at(-1)!.injected).toBeUndefined();
    // 直ったと分かった run の行に、その key が残る（入れた run の行には無い）
    const key = readState(deps.stateDir).slips["fx-01-heading"].key;
    expect(commands(deps).at(-1)!.fixed).toEqual([key]);
    expect(commands(deps).at(-2)!.fixed).toBeUndefined();
    expect(readState(deps.stateDir).slips["fx-01-heading"].fixed).toBe(true);
    expect(read(work, "html") + read(work, "css")).toBe(HTML + CSS);
  });

  it("3回目の提出の前の run では入れない", async () => {
    const { deps, work } = makeDeps("literal");
    // 候補の無い中身（js だけ。console.log( も for ( も無い）で2回提出する
    for (let i = 0; i < 2; i++) {
      write(work, { js: `let a${i} = 1;` });
      const ran = await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
      expect(commands(deps).at(-1)!.injected).toBeUndefined();
      expect((await runCommand(nextArgv(ran.output), deps)).exitCode).toBe(0);
    }
    write(work, { html: HTML, css: CSS });
    const ran = await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    expect(commands(deps).at(-1)!.injected).toBeUndefined();
    expect(read(work, "html") + read(work, "css")).toBe(HTML + CSS);
    expect(readState(deps.stateDir).slips).toEqual({});
    expect((await runCommand(nextArgv(ran.output), deps)).exitCode).toBe(0);
  });

  it("SIM_PERSONA なし（監督・メンター）では入れない", async () => {
    const { deps, work } = makeDeps(null);
    write(work, { html: HTML, css: CSS });
    await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    expect(commands(deps).at(-1)!.injected).toBeUndefined();
    expect(read(work, "html") + read(work, "css")).toBe(HTML + CSS);
    expect(fs.existsSync(path.join(deps.stateDir, "state.json"))).toBe(false);
  });

  it("ime では、全角とうっかりの両方が入る（うっかりは1つ）", async () => {
    const { deps, work } = makeDeps("ime");
    const html = Array.from({ length: 12 }, (_, i) => `<h1>見出し${i}</h1>\n<p>こんにちは (${i}) です</p>`).join("\n");
    write(work, { html, css: CSS });
    const ran = await runCommand(["run", "fx-01-heading", "fx-01-heading"], deps);
    const injected = commands(deps).at(-1)!.injected!;
    expect(injected.filter((m) => isSlipKey(m.key))).toHaveLength(1);
    expect(injected.filter((m) => !isSlipKey(m.key)).length).toBeGreaterThan(0);
    expect((await runCommand(nextArgv(ran.output), deps)).exitCode).toBe(0);
  });
});

describe("sim run（ime の CSS、道具のまちがいで読めない提出）", () => {
  const ID = "fx-01-heading";
  const FULLWIDTH_CSS = "h1 { color: red; margin: 0; }\np { padding: 4px; border: 0; }\n";
  const write = (work: string, f: { html?: string; css?: string; js?: string }, id = ID) => {
    const dir = path.join(work, id);
    fs.mkdirSync(dir, { recursive: true });
    for (const k of ["html", "css", "js"] as const) fs.writeFileSync(path.join(dir, k), f[k] ?? "");
  };
  const readCss = (work: string, id = ID) => fs.readFileSync(path.join(work, id, "css"), "utf8");
  const sample = { html: "", css: FULLWIDTH_CSS, js: "" };
  /** ime の CSS が当たる課題の名前を、教材の課題から探す（当たりは課題の名前で決まる） */
  const imeHit = content.assignments.map((a) => a.id).filter((id) => injectImeCss(sample, IME_PERSONA, id, 1, { injected: [], fixed: [] }).injected.length === 1);

  it("ime: 当たりの課題で CSS の全角が入り、injected に css:ime-css#… が残る。state にも入る", async () => {
    const hitId = imeHit[0];
    expect(hitId).toBeDefined();
    const { deps, work } = makeDeps("ime");
    write(work, { css: FULLWIDTH_CSS }, hitId);
    const ran = await runCommand(["run", hitId, hitId], deps);
    expect(ran.exitCode).toBe(0);
    const injected = commands(deps).at(-1)!.injected!;
    const css = injected.filter((m) => m.key.startsWith("css:ime-css#"));
    expect(css).toHaveLength(1);
    expect(isSlipKey(css[0].key)).toBe(false);
    expect(/[：；]/.test(readCss(work, hitId))).toBe(true);
    expect(readCss(work, hitId).split("\n")[css[0].line - 1]).toContain(css[0].to);
    // 画面の画像を撮る run にも、入れたあとの中身が渡る
    expect(ranFiles.at(-1)!.css).toBe(readCss(work, hitId));
    expect(readState(deps.stateDir).imeMistakes[hitId].injected).toContain(css[0].key);
  });

  it("ime の CSS を入れても、更新時刻は変わらない", async () => {
    const hitId = imeHit[0];
    const { deps, work } = makeDeps("ime");
    write(work, { css: FULLWIDTH_CSS }, hitId);
    const file = path.join(work, hitId, "css");
    const old = new Date("2026-01-02T03:04:05Z");
    fs.utimesSync(file, old, old);
    await runCommand(["run", hitId, hitId], deps);
    expect(/[：；]/.test(readCss(work, hitId))).toBe(true);
    expect(fs.statSync(file).mtimeMs).toBe(old.getTime());
  });

  it("literal と SIM_PERSONA なしでは、CSS の全角は入らない", async () => {
    for (const persona of ["literal", null]) {
      const hitId = imeHit[0];
      const { deps, work } = makeDeps(persona);
      write(work, { css: FULLWIDTH_CSS }, hitId);
      await runCommand(["run", hitId, hitId], deps);
      expect(/[：；]/.test(readCss(work, hitId))).toBe(false);
      expect((commands(deps).at(-1)!.injected ?? []).some((m) => m.key.includes("ime-css"))).toBe(false);
    }
  });

  it("うっかりで css の } が消えた中身を提出すると、offSyllabus.unparsed は []、unparsedInjected は [css]", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, { css: "h1 { color: red }\np { margin: 0 }\n" });
    const ran = await runCommand(["run", ID, ID], deps);
    const [m] = commands(deps).at(-1)!.injected!;
    expect(m.key).toBe("css:css-drop-brace#0");
    expect(readCss(work)).toBe("h1 { color: red \np { margin: 0 }\n");
    expect((await runCommand(nextArgv(ran.output), deps)).exitCode).toBe(0);
    const [sub] = readJsonl<{ offSyllabus: { unparsed: string[]; unparsedInjected?: string[] } }>(submissionsFile(deps.stateDir));
    expect(sub.offSyllabus.unparsed).toEqual([]);
    expect(sub.offSyllabus.unparsedInjected).toEqual(["css"]);
  });

  it("学習者が自分で壊した css は unparsed のまま。何も壊れていなければ unparsedInjected は []", async () => {
    const { deps, work } = makeDeps("literal");
    write(work, { css: "h1 { color: red }\np { margin: 0 }\n" });
    await runCommand(["run", ID, ID], deps);
    // 学習者が、入れられた } とは別のところを壊して出す
    write(work, { css: "h1 { color: red \np { margin: 0 \n" });
    const again = await runCommand(["run", ID, ID], deps);
    expect((await runCommand(nextArgv(again.output), deps)).exitCode).toBe(0);
    const [sub] = readJsonl<{ offSyllabus: { unparsed: string[]; unparsedInjected?: string[] } }>(submissionsFile(deps.stateDir));
    expect(sub.offSyllabus.unparsed).toEqual(["css"]);
    expect(sub.offSyllabus.unparsedInjected).toEqual([]);
  });
});

describe("前の sim との間（gapMs・lastEndedAt）", () => {
  it("学習者の sim は、終わった時刻を lastEndedAt に残し、次の命令に gapMs を残す（断らない）", async () => {
    const { deps } = makeDeps("literal", { calledAt: NOW - 5000 });
    await runCommand(["course"], deps);
    expect(readState(deps.stateDir).lastEndedAt).toBe(NOW);
    deps.calledAt = NOW + 400;
    const r = await runCommand(["course"], deps);
    expect(r.exitCode).toBe(0);
    expect(commands(deps).map((c) => c.gapMs)).toEqual([undefined, 400]);
  });
  it("監督（persona なし）と、calledAt の無い命令は gapMs を残さず、監督は lastEndedAt も書かない", async () => {
    const sup = makeDeps(null, { calledAt: NOW + 40 }).deps;
    await runCommand(["course"], sup);
    await runCommand(["course"], sup);
    expect(readState(sup.stateDir).lastEndedAt).toBeNull();
    expect(commands(sup).every((c) => c.gapMs === undefined)).toBe(true);

    const { deps } = makeDeps("literal");
    await runCommand(["course"], deps);
    await runCommand(["course"], deps);
    expect(readState(deps.stateDir).lastEndedAt).toBe(NOW);
    expect(commands(deps).every((c) => c.gapMs === undefined)).toBe(true);
  });
  it("断った命令（same-shell）にも gapMs を残し、lastEndedAt を書く", async () => {
    const { deps } = makeDeps("literal", { shellKey: "1:2", calledAt: NOW - 5000 });
    await runCommand(["course"], deps);
    deps.calledAt = NOW + 10;
    const r = await runCommand(["course"], deps);
    expect(r.exitCode).toBe(1);
    expect(commands(deps).at(-1)).toMatchObject({ refused: "same-shell", gapMs: 10 });
    expect(readState(deps.stateDir).lastEndedAt).toBe(NOW);
  });
  it("学習者で gapMs が SAME_TURN_MS 未満なら same-turn で断り、動かさない。次の行は、そのまま打てる命令", async () => {
    const { deps } = makeDeps("literal", { calledAt: NOW - 5000 });
    await runCommand(["course"], deps);
    deps.calledAt = NOW + SAME_TURN_MS - 1;
    const r = await runCommand(["lesson", "day3-multi"], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain(SAME_TURN_MESSAGE);
    expect(lastLine(r.output)).toBe("次の命令を打ちます: sim lesson day3-multi");
    expect(commands(deps).at(-1)?.refused).toBe("same-turn");
    expect(readState(deps.stateDir).readLessons).not.toContain("day3-multi");
  });
  it("gapMs が負（calledAt が lastEndedAt より前）でも same-turn で断る", async () => {
    const { deps } = makeDeps("literal", { calledAt: NOW - 5000 });
    await runCommand(["course"], deps);
    deps.calledAt = NOW - 100;
    const r = await runCommand(["lesson", "day3-multi"], deps);
    expect(r.exitCode).toBe(1);
    expect(commands(deps).at(-1)).toMatchObject({ refused: "same-turn", gapMs: -100 });
    expect(readState(deps.stateDir).readLessons).not.toContain("day3-multi");
  });
  it("same-turn の断りでも、外を指す引数は出さない", async () => {
    const { deps } = makeDeps("literal", { calledAt: NOW - 5000 });
    await runCommand(["course"], deps);
    deps.calledAt = NOW + 10;
    const r = await runCommand(["lesson", "/home/user/codeship/AGENTS.md"], deps);
    expect(r.output).not.toContain("codeship");
    expect(commands(deps).at(-1)?.refused).toBe("same-turn");
  });
  it("gapMs がちょうど SAME_TURN_MS なら通る", async () => {
    const { deps } = makeDeps("literal", { calledAt: NOW - 5000 });
    await runCommand(["course"], deps);
    deps.calledAt = NOW + SAME_TURN_MS;
    const r = await runCommand(["lesson", "day3-multi"], deps);
    expect(r.exitCode).toBe(0);
    expect(commands(deps).at(-1)?.refused).toBeUndefined();
    expect(readState(deps.stateDir).readLessons).toContain("day3-multi");
  });
  it("時刻が読めないとき（calledAt null、lastEndedAt の無い古い state.json）と監督は断らない", async () => {
    const noCalled = makeDeps("literal").deps;
    expect((await runCommand(["course"], noCalled)).exitCode).toBe(0);
    expect((await runCommand(["course"], noCalled)).exitCode).toBe(0);

    const old = makeDeps("literal", { calledAt: NOW }).deps;
    fs.mkdirSync(old.stateDir, { recursive: true });
    fs.writeFileSync(path.join(old.stateDir, "state.json"), "{}");
    expect((await runCommand(["course"], old)).exitCode).toBe(0);

    const sup = makeDeps(null, { calledAt: NOW }).deps;
    expect((await runCommand(["course"], sup)).exitCode).toBe(0);
    expect((await runCommand(["course"], sup)).exitCode).toBe(0);
  });
  it("3つ目の並列も断る（断った命令も lastEndedAt を書く）", async () => {
    const { deps } = makeDeps("literal", { calledAt: NOW - 5000 });
    await runCommand(["course"], deps);
    deps.calledAt = NOW + 10;
    expect((await runCommand(["lesson", "day3-multi"], deps)).exitCode).toBe(1);
    deps.calledAt = NOW + 20;
    const third = await runCommand(["lesson", "day2-style"], deps);
    expect(third.exitCode).toBe(1);
    expect(commands(deps).map((c) => c.refused)).toEqual([undefined, "same-turn", "same-turn"]);
    expect(readState(deps.stateDir).lastEndedAt).toBe(NOW);
  });
  it("ロックが新しければ same-turn で断り、state.json を書かない。古いロック（BUSY_STALE_MS より前）は取り直す。終わったらロックは消える", async () => {
    const { deps } = makeDeps("literal");
    const lock = path.join(deps.stateDir, "sim.lock");
    fs.mkdirSync(deps.stateDir, { recursive: true });
    fs.writeFileSync(lock, "");
    const busy = await runCommand(["course"], deps);
    expect(busy.exitCode).toBe(1);
    expect(busy.output).toContain(SAME_TURN_MESSAGE);
    expect(commands(deps).at(-1)).toMatchObject({ refused: "same-turn" });
    expect(fs.existsSync(path.join(deps.stateDir, "state.json"))).toBe(false);
    expect(fs.existsSync(lock)).toBe(true);

    const old = new Date(Date.now() - BUSY_STALE_MS - 1000);
    fs.utimesSync(lock, old, old);
    const r = await runCommand(["course"], deps);
    expect(r.exitCode).toBe(0);
    expect(fs.existsSync(lock)).toBe(false);
    expect(readState(deps.stateDir).lastEndedAt).toBe(NOW);
  });
  it("監督はロックを作らず、ロックがあっても断らない", async () => {
    const { deps } = makeDeps(null);
    fs.mkdirSync(deps.stateDir, { recursive: true });
    fs.writeFileSync(path.join(deps.stateDir, "sim.lock"), "");
    expect((await runCommand(["course"], deps)).exitCode).toBe(0);
  });
  it("命令が中で例外になっても（exitCode 2）、ロックは消える", async () => {
    const { deps } = makeDeps("literal");
    deps.withRunner = () => {
      throw new Error("boom");
    };
    const r = await runCommand(["try", "day3-multi", "1"], deps);
    expect(r.exitCode).toBe(2);
    expect(fs.existsSync(path.join(deps.stateDir, "sim.lock"))).toBe(false);
  });
  it("depsFromEnv は SIM_CALLED_AT を calledAt にする（13桁の数だけ。それ以外は null）", () => {
    const base = { SIM_STATE_DIR: "/tmp/x", NODE_ENV: "test" } as const;
    expect(depsFromEnv({ ...base, SIM_CALLED_AT: "1764817200123" }).calledAt).toBe(1764817200123);
    expect(depsFromEnv({ ...base, SIM_CALLED_AT: "17648172%3N" }).calledAt).toBeNull();
    expect(depsFromEnv({ ...base }).calledAt).toBeNull();
  });
  it("古い state.json（lastEndedAt なし・数でない）は null と読む", () => {
    const { deps } = makeDeps("literal");
    fs.mkdirSync(deps.stateDir, { recursive: true });
    fs.writeFileSync(path.join(deps.stateDir, "state.json"), "{}");
    expect(readState(deps.stateDir).lastEndedAt).toBeNull();
    fs.writeFileSync(path.join(deps.stateDir, "state.json"), '{"lastEndedAt":"x"}');
    expect(readState(deps.stateDir).lastEndedAt).toBeNull();
  });
});
