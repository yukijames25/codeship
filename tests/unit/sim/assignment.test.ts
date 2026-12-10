import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { runCommand, type SimDeps, type SimRun } from "../../../scripts/sim/app";
import { formatAssignment, formatResult } from "../../../scripts/sim/assignment-text";
import { loadSimContent, type SimContent } from "../../../scripts/sim/content";
import { readJsonl, type SubmissionRecord } from "../../../scripts/sim/state";
import { buildCourse } from "../../../src/lib/course";
import { DAILY_SUBMISSION_LIMIT } from "../../../src/config/limits";
import type { Assignment } from "../../../src/lib/content/schema";
import { EMPTY_RUN_RESULT, type RunResult } from "../../../src/lib/runner/srcdoc";
import { BAD_REQUEST_MESSAGE, LIMIT_MESSAGE, NOT_FOUND_MESSAGE } from "../../../src/lib/submissions/messages";

const FIXTURE_ROOT = fileURLToPath(new URL("./fixtures", import.meta.url));
const base = loadSimContent(FIXTURE_ROOT);
const heading = base.assignments.find((a) => a.id === "fx-01-heading") as Assignment;

const cssAssignment: Assignment = {
  ...heading,
  id: "fx-css",
  title: "CSS の課題",
  writeIn: "css",
  // 読み込んだ heading の writeTabs（["html"]）を引き継がない。テスト用の手書きの値として writeTabs を持たない
  writeTabs: undefined,
  starter: { html: "<h1>やあ</h1>", css: "", js: "" },
  statement: "色を付けます。\n\n```css\nh1 { color: red; }\n```",
  criteria: [
    { id: "c1", condition: "color がない", deduct: 3, explain: "color を書きます。", check: { type: "css_has", property: "color" } },
  ],
};
const aiAssignment: Assignment = {
  ...heading,
  id: "fx-ai",
  criteria: [
    ...heading.criteria,
    { id: "c2", condition: "考察が書けている", deduct: 2, explain: "考察を書きます。", check: { type: "ai" } },
  ],
};
const assignments = [...base.assignments, cssAssignment, aiAssignment];
const content: SimContent = { ...base, assignments, course: buildCourse(assignments, base.lessons) };

const tmpDirs: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "sim-asg-"));
  tmpDirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

interface Harness {
  deps: SimDeps;
  seen: {
    files: { html: string; css: string; js: string };
    assignment: Assignment | null;
    o?: { screenshot?: string; steps?: boolean };
  }[];
  cwd: string;
}
function makeDeps(run: Partial<RunResult> = {}): Harness {
  const root = tmp();
  const stateDir = path.join(root, "sim-runs", "run-1", "mina");
  const cwd = path.join(root, "work");
  fs.mkdirSync(cwd);
  const seen: Harness["seen"] = [];
  const fake: SimRun = async (files, assignment, o) => {
    seen.push({ files: { ...files }, assignment, o });
    return { ...EMPTY_RUN_RESULT, ...run };
  };
  return {
    cwd,
    seen,
    deps: {
      content,
      stateDir,
      callerCwd: cwd,
      workDir: null,
      now: () => new Date("2026-12-04T03:00:00Z"),
      withRunner: (fn) => fn(fake),
    },
  };
}
const records = (h: Harness) => readJsonl<SubmissionRecord>(path.join(h.deps.stateDir, "submissions.jsonl"));

describe("formatAssignment", () => {
  it("書く場所・採点基準・考察・最初のコードを画面の順で出す", () => {
    const out = formatAssignment(cssAssignment, content);
    expect(out).toContain("書く場所: CSS タブ（CSS）　→ フォルダ fx-css の中の css に書きます");
    expect(out).toContain("採点基準（10点満点）");
    expect(out).toContain("・color がない　-3点");
    expect(out).toContain("■ 考察：何をしたか書いてください。　→ フォルダ fx-css の中の reflection.txt に書きます");
    expect(out).toContain("わからなくなったら → 解説『");
    expect(out).toContain("<h1>やあ</h1>");
    expect(out).not.toContain("▼ css");
    const order = ["1日目の目安", "CSS の課題", "書く場所", "■ 課題", "■ 採点基準", "■ 考察", "■ 最初のコード"].map((s) =>
      out.indexOf(s),
    );
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it("書くタブが2つの課題は、書く場所の行に両方を出す", () => {
    const out = formatAssignment({ ...cssAssignment, writeIn: "html", writeTabs: ["html", "css"] }, content);
    expect(out).toContain("書く場所: HTML タブと CSS タブ　→ フォルダ fx-css の中の html と css に書きます\n");
  });
  it("書くタブが3つの課題は、「、」と「と」でつなぐ", () => {
    const out = formatAssignment({ ...cssAssignment, writeIn: "html", writeTabs: ["html", "css", "js"] }, content);
    expect(out).toContain("書く場所: HTML タブ、CSS タブと JS タブ　→ フォルダ fx-css の中の html、css と js に書きます\n");
  });
  it("writeTabs の無い課題は、今までの1つの行のまま", () => {
    const out = formatAssignment(cssAssignment, content);
    expect(out).toContain("書く場所: CSS タブ（CSS）　→ フォルダ fx-css の中の css に書きます\n");
  });
});

describe("assignment", () => {
  it("フォルダは1回だけ作り、2回目は書いた内容を触らない", async () => {
    const h = makeDeps();
    const first = await runCommand(["assignment", "fx-css"], h.deps);
    expect(first.exitCode).toBe(0);
    expect(first.output).toContain("フォルダ fx-css を用意しました（最初のコードが入っています）");
    const dir = path.join(h.cwd, "fx-css");
    expect(fs.readFileSync(path.join(dir, "html"), "utf8")).toBe("<h1>やあ</h1>");
    expect(fs.readFileSync(path.join(dir, "css"), "utf8")).toBe("");
    expect(fs.existsSync(path.join(dir, "js"))).toBe(true);
    expect(fs.readFileSync(path.join(dir, "reflection.txt"), "utf8")).toBe("");

    fs.writeFileSync(path.join(dir, "css"), "h1 { color: red; }");
    const second = await runCommand(["assignment", "fx-css"], h.deps);
    expect(second.output).toContain("フォルダ fx-css には、前に書いた内容が残っています");
    expect(second.output).toContain("前に書いた内容が残っています");
    expect(fs.readFileSync(path.join(dir, "css"), "utf8")).toBe("h1 { color: red; }");
  });

  it("知らない課題は exit 1", async () => {
    const r = await runCommand(["assignment", "nope"], makeDeps().deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain("見つかりません");
  });
});

async function setup(id: string, files: Record<string, string>, run: Partial<RunResult> = {}) {
  const h = makeDeps(run);
  await runCommand(["assignment", id], h.deps);
  for (const [k, v] of Object.entries(files)) fs.writeFileSync(path.join(h.cwd, id, k), v);
  return h;
}

describe("submit", () => {
  it("台本（steps）は submit のときだけ動かし、run（実行ボタン）では動かさない", async () => {
    const h = await setup("fx-01-heading", { html: "<h1>やあ</h1>" });
    await runCommand(["run", "fx-01-heading", "fx-01-heading"], h.deps);
    await runCommand(["submit", "fx-01-heading", "fx-01-heading"], h.deps);
    expect(h.seen).toHaveLength(2);
    expect(h.seen[0].o?.steps ?? false).toBe(false);
    expect(h.seen[1].o?.steps).toBe(true);
  });

  it("正解は満点を出し、attempt を数える", async () => {
    const h = await setup("fx-01-heading", { html: "<h1>やあ</h1>" });
    const r1 = await runCommand(["submit", "fx-01-heading", "fx-01-heading"], h.deps);
    expect(r1.exitCode).toBe(0);
    expect(r1.output.split("\n")[0]).toBe("10/10点");
    await runCommand(["submit", "fx-01-heading", "fx-01-heading"], h.deps);
    const recs = records(h);
    expect(recs.map((x) => x.attempt)).toEqual([1, 2]);
    expect(recs[0]).toMatchObject({
      runId: "run-1",
      persona: "mina",
      assignmentId: "fx-01-heading",
      ts: "2026-12-04T03:00:00.000Z",
      offSyllabus: expect.objectContaining({ tags: expect.any(Array) }),
    });
    expect(recs[0].contentVersion).toBe(heading.contentVersion);
    expect(h.seen[0].assignment?.id).toBe("fx-01-heading");
  });

  it("ai の基準があり考察を書いたら、暫定の点数になる（シミュレータは AI を呼ばない）", async () => {
    const h = await setup("fx-ai", { html: "<h1>やあ</h1>", "reflection.txt": "h1 で見出しを書きました" });
    const r = await runCommand(["submit", "fx-ai", "fx-ai"], h.deps);
    expect(r.output.split("\n")[0]).toBe("暫定 10/10点（考察はメンターが読んで判定します）");
    expect(r.output).toContain("保留　考察が書けている");
  });

  it("シミュレータの提出: 空白だけの考察 → rule の ✗（アプリと同じ）", async () => {
    const h = await setup("fx-ai", { html: "<h1>やあ</h1>", "reflection.txt": " 　\n" });
    const r = await runCommand(["submit", "fx-ai", "fx-ai"], h.deps);
    expect(r.output.split("\n")[0]).toBe("8/10点");
    expect(r.output).toContain("考察が書かれていません");
    const [rec] = records(h);
    expect(rec.result.status).toBe("graded");
    expect(rec.result.judgments.at(-1)).toMatchObject({ status: "violated", by: "rule" });
  });

  it("減点された基準は ✗ と点数と説明（4字下げ）を出す", async () => {
    const h = await setup("fx-01-heading", { html: "<p>x</p>" });
    const r = await runCommand(["submit", "fx-01-heading", "fx-01-heading"], h.deps);
    expect(r.output).toContain("6/10点");
    expect(r.output).toContain("✗ できていません　h1 がない　-4点\n    h1 を書きます。\n");
  });

  it("全角の記号と U+3000 を、実行にも記録にもそのまま渡す", async () => {
    const css = "h1 { color：red；　}";
    const h = await setup("fx-css", { css });
    await runCommand(["submit", "fx-css", "fx-css"], h.deps);
    expect(h.seen[0].files.css).toBe(css);
    expect(records(h)[0].css).toBe(css);
  });

  it("今日 50 回提出していたら、51 回目は断って何も足さない", async () => {
    const h = await setup("fx-01-heading", { html: "<h1>a</h1>" });
    const file = path.join(h.deps.stateDir, "submissions.jsonl");
    await runCommand(["submit", "fx-01-heading", "fx-01-heading"], h.deps);
    const [one] = records(h);
    fs.writeFileSync(file, Array.from({ length: DAILY_SUBMISSION_LIMIT }, () => JSON.stringify(one)).join("\n") + "\n");
    const r = await runCommand(["submit", "fx-01-heading", "fx-01-heading"], h.deps);
    expect(r.exitCode).toBe(1);
    expect(r.output.trim()).toBe(LIMIT_MESSAGE);
    expect(records(h)).toHaveLength(DAILY_SUBMISSION_LIMIT);
  });

  it("日本時間で昨日の提出は上限に数えない", async () => {
    const h = await setup("fx-01-heading", { html: "<h1>a</h1>" });
    await runCommand(["submit", "fx-01-heading", "fx-01-heading"], h.deps);
    const [one] = records(h);
    const old = { ...one, ts: "2026-12-03T00:00:00.000Z" };
    fs.writeFileSync(
      path.join(h.deps.stateDir, "submissions.jsonl"),
      Array.from({ length: DAILY_SUBMISSION_LIMIT }, () => JSON.stringify(old)).join("\n") + "\n",
    );
    const r = await runCommand(["submit", "fx-01-heading", "fx-01-heading"], h.deps);
    expect(r.exitCode).toBe(0);
  });

  it("50,001 文字の js は形が正しくない扱いで、記録しない", async () => {
    const h = await setup("fx-01-heading", { js: "a".repeat(50_001) });
    const r = await runCommand(["submit", "fx-01-heading", "fx-01-heading"], h.deps);
    expect(r.exitCode).toBe(1);
    expect(r.output).toBe(`${BAD_REQUEST_MESSAGE}\n書いた内容はフォルダに残っています\n`);
    expect(records(h)).toHaveLength(0);
  });

  it("知らない課題は NOT_FOUND_MESSAGE", async () => {
    const h = makeDeps();
    const r = await runCommand(["submit", "nope", "x"], h.deps);
    expect(r.exitCode).toBe(1);
    expect(r.output.trim()).toBe(NOT_FOUND_MESSAGE);
  });

  it("提出したあと course に最高点が出る", async () => {
    const h = await setup("fx-01-heading", { html: "<h1>a</h1>" });
    await runCommand(["submit", "fx-01-heading", "fx-01-heading"], h.deps);
    const r = await runCommand(["course"], h.deps);
    expect(r.output).toContain("見出しを書く　最高点 10/10");
  });
});

describe("formatResult", () => {
  it("メモは減点された行だけに出す（画面と同じ）", () => {
    const text = formatResult({
      score: 8,
      maxScore: 10,
      status: "graded",
      judgments: [
        { criterionId: "a", condition: "合格の条件", explain: "e1", deduct: 1, status: "ok", note: "合格のメモ" },
        { criterionId: "b", condition: "保留の条件", explain: "e2", deduct: 1, status: "pending", note: "保留のメモ" },
        { criterionId: "c", condition: "減点の条件", explain: "e3", deduct: 2, status: "violated", note: "減点のメモ" },
      ],
    });
    expect(text).toContain("減点のメモ");
    expect(text).not.toContain("合格のメモ");
    expect(text).not.toContain("保留のメモ");
  });
  it("ok と保留の行は label を出し、減点の行は condition を出す（label が無ければ condition）", () => {
    const text = formatResult({
      score: 8,
      maxScore: 10,
      status: "partial",
      judgments: [
        { criterionId: "a", condition: "h1 がない", label: "h1 がある", explain: "e1", deduct: 1, status: "ok" },
        { criterionId: "b", condition: "考察が合っていない", label: "考察が合っている", explain: "e2", deduct: 1, status: "pending" },
        { criterionId: "c", condition: "p がない", label: "p がある", explain: "e3", deduct: 2, status: "violated" },
        { criterionId: "d", condition: "古い条件", explain: "e4", deduct: 1, status: "ok" },
      ],
    });
    expect(text).toContain("✓ できています　h1 がある\n");
    expect(text).toContain("保留　考察が合っている\n");
    expect(text).toContain("✗ できていません　p がない　-2点\n");
    expect(text).toContain("✓ できています　古い条件\n");
    expect(text).not.toContain("h1 がない");
    expect(text).not.toContain("p がある");
  });
});
