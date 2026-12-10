import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { runCommand, type SimDeps, type SimRun } from "../../../scripts/sim/app";
import { readLearnerFiles } from "../../../scripts/sim/browser";
import { loadSimContent } from "../../../scripts/sim/content";
import { formatRunOutput, formatTryOutput } from "../../../scripts/sim/run-text";
import type { TryFiles } from "../../../src/lib/content/try-block";
import type { Assignment } from "../../../src/lib/content/schema";
import { EMPTY_RUN_RESULT, LOOP_LIMIT_ERROR, type RunResult } from "../../../src/lib/runner/srcdoc";
import { RUN_TEXT, TRY_TEXT, runErrorText } from "../../../src/lib/screen-text";

const FIXTURE_ROOT = fileURLToPath(new URL("./fixtures", import.meta.url));
const content = loadSimContent(FIXTURE_ROOT);

const result = (p: Partial<RunResult>): RunResult => ({ ...EMPTY_RUN_RESULT, ...p });
const files = (p: Partial<TryFiles>): TryFiles => ({ html: "", css: "", js: "", ...p });

interface Call {
  files: TryFiles;
  assignment: Assignment | null;
}

const tmpDirs: string[] = [];
function makeDeps(runResult: RunResult = result({ logs: ["ok"] })): { deps: SimDeps; calls: Call[]; work: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sim-run-"));
  tmpDirs.push(root);
  const work = path.join(root, "work");
  fs.mkdirSync(work);
  const calls: Call[] = [];
  const run: SimRun = async (f, assignment) => {
    calls.push({ files: f, assignment });
    return runResult;
  };
  const deps: SimDeps = {
    content,
    stateDir: path.join(root, "state"),
    callerCwd: work,
    workDir: work,
    now: () => new Date("2026-12-04T00:00:00Z"),
    withRunner: (fn) => fn(run),
  };
  return { deps, calls, work };
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("formatRunOutput（課題画面の「実行」）", () => {
  it("時間切れなら ■ 出力 の下は RUN_TEXT.timedOut だけ", () => {
    const out = formatRunOutput(result({ timedOut: true, logs: ["x"], errors: ["e"] }));
    expect(out.slice(out.indexOf("■ 出力"))).toBe(`■ 出力\n${RUN_TEXT.timedOut}\n`);
  });

  it("ログ（空の行も1行）のあとにエラーを画面と同じ文で出す", () => {
    const out = formatRunOutput(result({ logs: ["a", ""], errors: [LOOP_LIMIT_ERROR] }));
    expect(out.slice(out.indexOf("■ 出力"))).toBe(`■ 出力\na\n\n${runErrorText(LOOP_LIMIT_ERROR)}\n`);
  });

  it("何も出なければ RUN_TEXT.empty。ページの文字が空なら（何も表示されていません）", () => {
    const out = formatRunOutput(result({}));
    expect(out).toBe(`■ 実行結果（ページの文字）\n（何も表示されていません）\n\n■ 出力\n${RUN_TEXT.empty}\n`);
  });

  it("ページの文字は ■ 実行結果 の下にそのまま出す", () => {
    const out = formatRunOutput(result({ bodyText: "見出し　です" }));
    expect(out.startsWith("■ 実行結果（ページの文字）\n見出し　です\n")).toBe(true);
  });
});

describe("formatTryOutput（解説の「動かしてみる」）", () => {
  it("JS だけの例で何も出なければ TRY_TEXT.empty。実行結果の欄はない", () => {
    const out = formatTryOutput(3, files({ js: "let a = 1;" }), result({}));
    expect(out).toBe(`【動かしてみる 3 の結果】\n${TRY_TEXT.empty}\n`);
    expect(out).not.toContain("実行結果");
  });

  it("JS の例はログを1行ずつ出す", () => {
    const out = formatTryOutput(1, files({ js: "console.log(1)" }), result({ logs: ["こんにちは", "100"] }));
    expect(out).toBe("【動かしてみる 1 の結果】\nこんにちは\n100\n");
  });

  it("HTML か CSS がある例はページの文字を出し、空の文言は出さない", () => {
    const out = formatTryOutput(1, files({ html: "<p>赤</p>" }), result({ bodyText: "赤" }));
    expect(out).toContain("■ 実行結果（ページの文字）\n赤");
    expect(out).not.toContain(TRY_TEXT.empty);
  });

  it("時間切れとエラーは画面と同じ文で出す", () => {
    const out = formatTryOutput(2, files({ js: "while(true){}" }), result({ timedOut: true, errors: [LOOP_LIMIT_ERROR] }));
    expect(out).toContain(TRY_TEXT.timedOut);
    expect(out).toContain(runErrorText(LOOP_LIMIT_ERROR));
    expect(out).not.toContain(TRY_TEXT.empty);
  });
});

describe("readLearnerFiles", () => {
  it("無いファイルは空のタブ。中身はそのまま（全角の空白も削らない）", () => {
    const { work } = makeDeps();
    const dir = path.join(work, "a");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "js"), "console.log(1)；　\n");
    expect(readLearnerFiles(dir)).toEqual({ html: "", css: "", js: "console.log(1)；　\n", reflection: "" });
  });
});

describe("sim run", () => {
  it("js だけのフォルダは、html と css を空にして課題と一緒に動かす", async () => {
    const { deps, calls, work } = makeDeps(result({ logs: ["2"] }));
    fs.mkdirSync(path.join(work, "a1"));
    fs.writeFileSync(path.join(work, "a1", "js"), "console.log(1+1)");
    const r = await runCommand(["run", "fx-01-heading", "a1"], deps);
    expect(r.exitCode).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0].files).toEqual({ html: "", css: "", js: "console.log(1+1)" });
    expect(calls[0].assignment?.id).toBe("fx-01-heading");
    expect(r.output).toBe(
      formatRunOutput(result({ logs: ["2"] })) +
        "画面の画像: a1/screen.png（ファイルを読む道具で開くと、実行結果の画面が見られます）\n",
    );
  });

  it("無いフォルダは exit 1 で「フォルダ『nope』が見つかりません」", async () => {
    const { deps, calls } = makeDeps();
    const r = await runCommand(["run", "fx-01-heading", "nope"], deps);
    expect(r).toEqual({ exitCode: 1, output: "フォルダ『nope』が見つかりません\n" });
    expect(calls).toHaveLength(0);
  });

  it("知らない課題は exit 1", async () => {
    const { deps, calls } = makeDeps();
    const r = await runCommand(["run", "zz", "a1"], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain("課題「zz」は見つかりません");
    expect(calls).toHaveLength(0);
  });

  it("作業用のフォルダの外は使えない（何も動かさない）", async () => {
    const { deps, calls } = makeDeps();
    const r = await runCommand(["run", "fx-01-heading", ".."], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain("は使えません");
    expect(calls).toHaveLength(0);
  });
});

describe("sim try", () => {
  it("フォルダなしなら、例をそのまま課題なしで動かす", async () => {
    const { deps, calls } = makeDeps(result({ logs: ["こんにちは"] }));
    const r = await runCommand(["try", "day2-style", "2"], deps);
    expect(r.exitCode).toBe(0);
    expect(calls).toEqual([{ files: files({ js: 'console.log("こんにちは");' }), assignment: null }]);
    expect(r.output).toBe("【動かしてみる 2 の結果】\nこんにちは\n");
  });

  it("まだ無いフォルダには例をコピーしてから動かし、あるフォルダはその中身を動かす", async () => {
    const { deps, calls, work } = makeDeps(result({ bodyText: "赤くなります" }));
    const r = await runCommand(["try", "day2-style", "1", "t1"], deps);
    expect(r.exitCode).toBe(0);
    expect(r.output.startsWith("フォルダ『t1』に例をコピーしました。書きかえてから、もう一度同じ命令で動かせます。\n")).toBe(true);
    expect(fs.readFileSync(path.join(work, "t1", "html"), "utf8")).toBe('<p id="a">赤くなります</p>');
    expect(fs.readFileSync(path.join(work, "t1", "css"), "utf8")).toBe("#a { color: red; }");
    expect(fs.readFileSync(path.join(work, "t1", "js"), "utf8")).toBe("");

    fs.writeFileSync(path.join(work, "t1", "html"), "<p>青</p>");
    const r2 = await runCommand(["try", "day2-style", "1", "t1"], deps);
    expect(r2.output).not.toContain("コピーしました");
    expect(calls[1].files).toEqual({ html: "<p>青</p>", css: "#a { color: red; }", js: "" });
    expect(calls[1].assignment).toBeNull();
  });

  it("番号が範囲外・数字でない・全角の数字なら exit 1", async () => {
    const { deps, calls } = makeDeps();
    for (const n of ["0", "3", "x", "１", "1.0", undefined]) {
      const r = await runCommand(["try", "day2-style", ...(n === undefined ? [] : [n])], deps);
      expect(r).toEqual({ exitCode: 1, output: "この解説の「動かしてみる」は 1〜2 番です\n" });
    }
    expect(calls).toHaveLength(0);
  });

  it("知らない解説は exit 1", async () => {
    const { deps } = makeDeps();
    const r = await runCommand(["try", "nope", "1"], deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain("解説「nope」は見つかりません");
  });
});
