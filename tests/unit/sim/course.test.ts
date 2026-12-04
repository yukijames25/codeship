import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { runCommand, type SimDeps } from "../../../scripts/sim/app";
import { loadSimContent } from "../../../scripts/sim/content";
import { formatCourse } from "../../../scripts/sim/course-text";
import { readJsonl } from "../../../scripts/sim/state";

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

const record = (assignmentId: string, score: number, status: "graded" | "partial") => ({
  assignmentId,
  result: { score, maxScore: 10, status },
});

describe("formatCourse", () => {
  it("fixture の日ごとの見出しを順に出す（9日目もコードの変更なしで出る）", () => {
    const out = formatCourse(content, [], []);
    const a = out.indexOf("はじめに");
    const b = out.indexOf("1日目の目安");
    const c = out.indexOf("9日目の目安");
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
    expect(out).toContain("  解説『9日目の追加の話』  → sim lesson day9-extra");
    expect(out).toContain("  9日目の課題　未提出  → sim assignment fx-09-extra");
  });

  it("読んだ解説には ✓ が付く", () => {
    const out = formatCourse(content, ["day1-tags"], []);
    expect(out).toContain("  解説『タグの話』 ✓  → sim lesson day1-tags");
    expect(out).toContain("  解説『色の話』  → sim lesson day2-style");
  });

  it("最高点と、最後の提出の暫定を出す。未提出は「未提出」", () => {
    const out = formatCourse(content, [], [record("fx-01-heading", 4, "graded"), record("fx-01-heading", 10, "partial")]);
    expect(out).toContain("  見出しを書く　最高点 10/10（暫定）  → sim assignment fx-01-heading");
    expect(out).toContain("  色を付ける　未提出  → sim assignment fx-02-color");
  });
});

describe("runCommand", () => {
  it("course は exit 0 で、commands.jsonl に1行追記する", async () => {
    const deps = makeDeps();
    const r = await runCommand(["course"], deps);
    expect(r.exitCode).toBe(0);
    expect(r.output).toContain("はじめに");
    const lines = readJsonl<{ ts: string; argv: string[]; exitCode: number; output: string }>(
      path.join(deps.stateDir, "commands.jsonl"),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ ts: "2026-12-04T00:00:00.000Z", argv: ["course"], exitCode: 0, output: r.output });
  });

  it("知らない命令は exit 1 で使い方を出す", async () => {
    const r = await runCommand(["nope"], makeDeps());
    expect(r.exitCode).toBe(1);
    expect(r.output.startsWith("codeship の練習用の道具です。")).toBe(true);
  });

  it("引数なしと help は exit 0 で使い方を出す", async () => {
    for (const argv of [[], ["help"]]) {
      const r = await runCommand(argv, makeDeps());
      expect(r.exitCode).toBe(0);
      expect(r.output.startsWith("codeship の練習用の道具です。")).toBe(true);
    }
  });

  it("命令の中の思わぬエラーは exit 2 で、スタックを JSONL にも残す", async () => {
    const deps = makeDeps();
    deps.content = { lessons: [], assignments: [], course: null as never };
    const r = await runCommand(["course"], deps);
    expect(r.exitCode).toBe(2);
    expect(r.output).toMatch(/TypeError/);
    const [line] = readJsonl<{ exitCode: number; output: string }>(path.join(deps.stateDir, "commands.jsonl"));
    expect(line.exitCode).toBe(2);
    expect(line.output).toBe(r.output);
  });
});
