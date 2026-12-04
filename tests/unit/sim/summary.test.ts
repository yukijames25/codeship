import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { loadSimContent } from "../../../scripts/sim/content";
import { SLIP_KINDS } from "../../../scripts/sim/inject";
import { parseRenderArgs } from "../../../scripts/sim/render";
import { collectStats, notesHeadingMarks, renderSummary, writeSummary } from "../../../scripts/sim/summary";

const FIXTURE_ROOT = fileURLToPath(new URL("./fixtures", import.meta.url));
const content = loadSimContent(FIXTURE_ROOT);
const ASSIGNMENTS = content.assignments.map((a) => a.id);

const tmpDirs: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "sim-summary-"));
  tmpDirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const none: { tags: string[]; cssProps: string[]; js: string[]; unparsed: string[] } = { tags: [], cssProps: [], js: [], unparsed: [] };
function sub(assignmentId: string, attempt: number, full: boolean, off = none) {
  return {
    ts: "2026-12-04T00:00:00Z",
    runId: "r1",
    persona: "x",
    assignmentId,
    attempt,
    result: { score: full ? 10 : 6, maxScore: 10, status: full ? "graded" : "partial" },
    offSyllabus: off,
  };
}
function jsonl(file: string, rows: unknown[]) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
}
function persona(
  runDir: string,
  id: string,
  o: {
    subs: unknown[];
    mentor?: unknown[];
    nudges?: unknown[];
    violations?: unknown[];
    valid?: boolean | null;
    /** status.json の残りの欄。省くと今の形（deniedAttempts: []） */
    status?: Record<string, unknown>;
  },
) {
  const dir = path.join(runDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "session.json"), "{}");
  const violations = o.violations ?? [];
  // valid: null は、valid の無い古い status.json（計画4まで）
  const valid = o.valid === undefined ? violations.length === 0 : o.valid;
  fs.writeFileSync(
    path.join(dir, "status.json"),
    JSON.stringify({
      state: "finished",
      exitCode: 0,
      toolCalls: 5,
      violations,
      ...(o.status ?? { deniedAttempts: [] }),
      ...(valid === null ? {} : { valid }),
    }),
  );
  jsonl(path.join(dir, "submissions.jsonl"), o.subs);
  if (o.mentor) jsonl(path.join(dir, "mentor.jsonl"), o.mentor);
  if (o.nudges) jsonl(path.join(dir, "nudges.jsonl"), o.nudges);
}

function makeRun(): string {
  const runDir = tmp();
  persona(runDir, "a", {
    subs: ASSIGNMENTS.flatMap((id) => [sub(id, 1, false), sub(id, 2, false), sub(id, 3, true)]),
  });
  persona(runDir, "b", {
    subs: ASSIGNMENTS.flatMap((id) =>
      id === "fx-01-heading"
        ? [1, 2, 3, 4, 5].map((n) => sub(id, n, false)).concat(sub(id, 6, true))
        : [sub(id, 1, true, { ...none, tags: ["marquee"] })],
    ),
    mentor: [
      { ts: "t", itemId: "fx-01-heading", question: "q", hint: "h" },
      { ts: "t", itemId: "day1-tags", question: "q", hint: "h" },
    ],
    nudges: [{ ts: "t", kind: "continue" }, { ts: "t", kind: "continue" }, { ts: "t", kind: "continue" }],
    violations: [{ tool: "Bash", input: "ls", reason: "sim 以外の命令" }],
  });
  jsonl(path.join(runDir, "b", "commands.jsonl"), [
    { ts: "t", argv: ["submit", "x", "a"], exitCode: 1, refused: "submit-before-run" },
    { ts: "t", argv: ["submit", "x", "a"], exitCode: 1, refused: "submit-before-run" },
    { ts: "t", argv: ["assignment", "x"], exitCode: 1, refused: "assignment-before-try" },
    { ts: "t", argv: ["assignment", "x", "abc"], exitCode: 1, refused: "assignment-pass" },
    { ts: "t", argv: ["submit", "x", "a"], exitCode: 1, refused: "submit-pass" },
    { ts: "t", argv: ["course"], exitCode: 1, refused: "same-shell" },
    { ts: "t", argv: ["course"], exitCode: 1, refused: "same-shell" },
    { ts: "t", argv: ["course"], exitCode: 1, refused: "same-turn" },
    { ts: "t", argv: ["course"], exitCode: 0, gapMs: 40 },
    { ts: "t", argv: ["course"], exitCode: 0, gapMs: 1300 },
    {
      ts: "t",
      argv: ["run", "x", "x"],
      exitCode: 0,
      injected: [
        { file: "html", line: 1, key: "html:ん<#0", from: "<", to: "＜" },
        { file: "css", line: 2, key: "css:色:#0", from: ":", to: "：" },
      ],
    },
    { ts: "t", argv: ["run", "x", "x"], exitCode: 0, injected: [{ file: "js", line: 1, key: "js:こ;#0", from: ";", to: "；" }] },
    {
      ts: "t",
      argv: ["run", "y", "y"],
      exitCode: 0,
      injected: [{ file: "css", line: 1, key: "css:css-drop-brace#0", from: "h1 { color: red; }", to: "h1 { color: red; " }],
    },
    {
      ts: "t",
      argv: ["run", "z", "z"],
      exitCode: 0,
      injected: [{ file: "html", line: 2, key: "html:html-h1-hl#1", from: "<h1>a</h1>", to: "<hl>a</h1>" }],
    },
  ]);
  fs.writeFileSync(
    path.join(runDir, "b", "state.json"),
    JSON.stringify({
      imeMistakes: { x: { injected: ["html:ん<#0", "css:色:#0", "js:こ;#0"], fixed: ["html:ん<#0"] } },
      slips: {
        y: { kind: "css-drop-brace", file: "css", key: "css:css-drop-brace#0", after: "h1 { color: red; ", fixed: true },
        z: { kind: "html-h1-hl", file: "html", key: "html:html-h1-hl#1", after: "<hl>a</h1>", fixed: false },
      },
    }),
  );
  // session.json の無いフォルダは数えない
  fs.mkdirSync(path.join(runDir, "work-copy"));
  return runDir;
}

describe("collectStats", () => {
  const stats = collectStats(makeRun(), content);
  const a = stats.find((s) => s.persona === "a")!;
  const b = stats.find((s) => s.persona === "b")!;

  it("session.json のあるフォルダだけを、名前順に数える", () => {
    expect(stats.map((s) => s.persona)).toEqual(["a", "b"]);
  });
  it("課題の一覧は教材から来る（fixture の3課題）", () => {
    expect(a.perAssignment.map((p) => p.id)).toEqual(ASSIGNMENTS);
    expect(a.perAssignment).toHaveLength(3);
  });
  it("A は全部3回目で満点、5回以内", () => {
    expect(a.perAssignment.every((p) => p.fullAt === 3 && p.within5 && p.attempts === 3)).toBe(true);
    expect(a.state).toBe("finished");
  });
  it("B は1つが6回目で満点、5回以内ではない", () => {
    const row = b.perAssignment.find((p) => p.id === "fx-01-heading")!;
    expect(row).toMatchObject({ attempts: 6, fullAt: 6, within5: false });
    expect(b.perAssignment.filter((p) => !p.within5)).toHaveLength(1);
  });
  it("メンターは、項目の日ごとに数える", () => {
    expect(b.mentorByDay[1]).toBe(2);
    expect(a.mentorByDay).toEqual({});
  });
  it("教材に無い印のある提出、違反、続けるの回数を数える", () => {
    expect(b.offSyllabusSubmissions).toBe(2);
    expect(b.violations).toBe(1);
    expect(b.nudges).toBe(3);
    expect(a.offSyllabusSubmissions).toBe(0);
    expect(a.nudges).toBe(0);
  });
  it("sim に断られた回数を、種類ごとに commands.jsonl から数える", () => {
    expect(b.refusals).toEqual({
      "submit-before-run": 2,
      "assignment-before-try": 1,
      "skim-limit": 0,
      "assignment-pass": 1,
      "submit-pass": 1,
      "same-shell": 2,
      "same-turn": 1,
    });
    expect(a.refusals).toEqual({
      "submit-before-run": 0,
      "assignment-before-try": 0,
      "skim-limit": 0,
      "assignment-pass": 0,
      "submit-pass": 0,
      "same-shell": 0,
      "same-turn": 0,
    });
  });
  it("道具が入れたまちがいの数を commands.jsonl から、学習者が直した数を state.json から、全角とうっかりに分けて数える", () => {
    expect(b.imeInjected).toBe(3);
    expect(b.imeFixed).toBe(1);
    expect(b.slipsInjected).toBe(2);
    expect(b.slipsFixed).toBe(1);
    expect(a.imeInjected).toBe(0);
    expect(a.imeFixed).toBe(0);
    expect(a.slipsInjected).toBe(0);
    expect(a.slipsFixed).toBe(0);
  });
  it("提出の無い課題は attempts 0・fullAt null", () => {
    const runDir = tmp();
    persona(runDir, "c", { subs: [] });
    const [c] = collectStats(runDir, content);
    expect(c.perAssignment.every((p) => p.attempts === 0 && p.fullAt === null && !p.within5)).toBe(true);
  });
});

describe("renderSummary", () => {
  const out = renderSummary(collectStats(makeRun(), content), "r1", "bank 件数: 12");
  it("{{ が残らない", () => {
    expect(out).not.toContain("{{");
  });
  it("基準1は違反のある b を数えずに未判定、基準3は未達と書く", () => {
    expect(out).toMatch(/基準1[^\n]*未判定[^\n]*b/);
    expect(out).toMatch(/基準3[^\n]*未達/);
  });
  it("表に課題の行・続ける回数があり、runId と mistakes:stats が入る", () => {
    for (const id of ASSIGNMENTS) expect(out).toContain(id);
    expect(out).toContain("r1");
    expect(out).toContain("bank 件数: 12");
    expect(out).toMatch(/続ける[^\n]*3/);
    expect(out).toContain(
      "- sim に断られた命令: 提出の前の実行 2 回、課題の前の「動かしてみる」 1 回、流し読みの上限 0 回、" +
        "課題の合言葉 1 回、提出の合言葉 1 回、同じシェルの2回目 2 回、同じ発言の2つ目 1 回\n",
    );
    expect(out).toContain("- 道具が入れたまちがい: 全角 3 か所（直した 1）、うっかり 2 件（直した 1）\n");
    expect(out).toContain("- 道具が入れたまちがい: 全角 0 か所（直した 0）、うっかり 0 件（直した 0）\n");
  });
  it("道具のまちがいで読めなかった提出は、教材に無い印に数えず、上の行に出す。古い記録（unparsedInjected なし）も読める", () => {
    const runDir = tmp();
    persona(runDir, "c", {
      subs: [
        sub("fx-01-heading", 1, false, { ...none, unparsedInjected: ["css"] } as typeof none),
        sub("fx-01-heading", 2, false, { ...none, unparsed: ["css"] }),
        sub("fx-01-heading", 3, true),
      ],
    });
    const [c] = collectStats(runDir, content);
    expect(c.offSyllabusSubmissions).toBe(1);
    expect(c.unparsedInjectedSubmissions).toBe(1);
    const text = renderSummary([c], "r", "");
    expect(text).toContain("- 道具のまちがいで読めなかった提出: 1 提出（教材に無い印には数えない）\n");
    expect(text).toContain("- c: 1 提出\n");
    expect(text.indexOf("- 道具が入れたまちがい:")).toBeLessThan(text.indexOf("- 道具のまちがいで読めなかった提出:"));
    // 数のある persona が無い（a, b）表にも、0 で出る
    expect(out).toContain("- 道具のまちがいで読めなかった提出: 0 提出（教材に無い印には数えない）\n");
  });
  it("前の sim との間: しきい値より短い回数と、以上の最小。gapMs が無ければ 0 回と -", () => {
    const line = (below: number, min: string) =>
      `- 前の sim との間: 250ms 未満 ${below} 回、250ms 以上の最小 ${min}（250ms 未満は、同じ発言の2つ目の疑い）\n`;
    expect(out).toContain(line(1, "1300 ms"));
    expect(out).toContain(line(0, "-"));
  });
  it("全員が5回以内・メンター0なら基準1と3は達成", () => {
    const runDir = tmp();
    persona(runDir, "a", { subs: ASSIGNMENTS.map((id) => sub(id, 1, true)) });
    const ok = renderSummary(collectStats(runDir, content), "r2", "");
    expect(ok).toMatch(/基準1[^\n]*達成/);
    expect(ok).toMatch(/基準3[^\n]*達成/);
    expect(ok).not.toContain("{{");
  });
  it("監督が埋める欄と、問題の種類（ペルソナ入り）がある", () => {
    for (const w of ["基準2", "基準4", "基準5", "解説", "課題文", "採点", "画面", "道具", "ペルソナ", "直したもの", "保存庫に足した件数"]) {
      expect(out).toContain(w);
    }
  });
  it("メンターが1日に1回なら基準3は達成、同じ日に2回なら未達、別の日に1回ずつなら達成", () => {
    const run = (mentor: { itemId: string }[]) => {
      const runDir = tmp();
      persona(runDir, "a", { subs: ASSIGNMENTS.map((id) => sub(id, 1, true)), mentor });
      return renderSummary(collectStats(runDir, content), "r", "");
    };
    expect(run([{ itemId: "fx-01-heading" }])).toMatch(/基準3[^\n]*達成/);
    expect(run([{ itemId: "fx-01-heading" }, { itemId: "fx-02-color" }])).toMatch(/基準3[^\n]*達成/);
    expect(run([{ itemId: "fx-01-heading" }, { itemId: "fx-01-heading" }])).toMatch(/基準3[^\n]*未達/);
  });
  it("日の分からないメンター記録があれば、基準3は「未判定」で、件数を出す", () => {
    const runDir = tmp();
    persona(runDir, "a", {
      subs: ASSIGNMENTS.map((id) => sub(id, 1, true)),
      mentor: [{ itemId: "全体" }, { itemId: "fx-01-heading" }, {}],
    });
    const stats = collectStats(runDir, content);
    expect(stats[0].mentorUnknownDay).toBe(2);
    expect(stats[0].mentorByDay).toEqual({ 1: 1 });
    const out = renderSummary(stats, "r", "");
    expect(out).toMatch(/基準3[^\n]*未判定[^\n]*2/);
    expect(out).not.toMatch(/基準3[^\n]*達成/);
    expect(out).toMatch(/メンターのヒント: 3 回[^\n]*日が不明 2/);
  });
  it("日が不明でも、同じ日に2回あれば未達", () => {
    const runDir = tmp();
    persona(runDir, "a", {
      subs: ASSIGNMENTS.map((id) => sub(id, 1, true)),
      mentor: [{ itemId: "全体" }, { itemId: "fx-01-heading" }, { itemId: "fx-01-heading" }],
    });
    expect(renderSummary(collectStats(runDir, content), "r", "")).toMatch(/基準3[^\n]*未達/);
  });
  it("メンター記録の itemId が名前（タイトル）でも日を引ける", () => {
    const runDir = tmp();
    persona(runDir, "a", { subs: [], mentor: [{ itemId: "見出しを書く" }] });
    const [a] = collectStats(runDir, content);
    expect(a.mentorByDay).toEqual({ 1: 1 });
    expect(a.mentorUnknownDay).toBe(0);
  });
  it("valid でないペルソナがいれば、基準1は「未判定」で、名前を出す", () => {
    const runDir = tmp();
    persona(runDir, "a", { subs: ASSIGNMENTS.map((id) => sub(id, 1, true)) });
    persona(runDir, "b", {
      subs: ASSIGNMENTS.map((id) => sub(id, 1, true)),
      violations: [{ tool: "Bash", input: "sim a; sim b", reason: "命令をつないでいる" }],
    });
    const stats = collectStats(runDir, content);
    expect(stats.map((s) => s.valid)).toEqual([true, false]);
    const out = renderSummary(stats, "r", "");
    expect(out).toMatch(/基準1[^\n]*未判定[^\n]*b/);
    expect(out).not.toMatch(/基準1[^\n]*達成/);
  });
  it("valid なペルソナに5回を超えた課題があれば、基準1は未達", () => {
    const runDir = tmp();
    persona(runDir, "a", { subs: ASSIGNMENTS.map((id) => sub(id, 6, true)) });
    persona(runDir, "b", { subs: ASSIGNMENTS.map((id) => sub(id, 1, true)), violations: [{ tool: "Bash", input: "ls", reason: "x" }] });
    expect(renderSummary(collectStats(runDir, content), "r", "")).toMatch(/基準1[^\n]*未達/);
  });
  it("status.json が無いペルソナは valid でない", () => {
    const runDir = tmp();
    persona(runDir, "a", { subs: [] });
    fs.rmSync(path.join(runDir, "a", "status.json"));
    expect(collectStats(runDir, content)[0].valid).toBe(false);
  });
  it("valid の無い古い status.json は、違反の数で決める", () => {
    const runDir = tmp();
    persona(runDir, "a", { subs: [], valid: null });
    persona(runDir, "b", { subs: [], valid: null, violations: [{ tool: "Bash", input: "ls", reason: "x" }] });
    expect(collectStats(runDir, content).map((s) => s.valid)).toEqual([true, false]);
  });
  it("断られた試みは、status.json の deniedAttempts の数。古い denied だけなら、その数。どちらも無ければ 0", () => {
    const runDir = tmp();
    const attempt = { tool: "Bash", input: "cat x", reason: "sim 以外の命令" };
    persona(runDir, "a", { subs: [], status: { deniedAttempts: [attempt, attempt] } });
    persona(runDir, "b", { subs: [], status: { denied: 3 } });
    persona(runDir, "c", { subs: [], status: {} });
    expect(collectStats(runDir, content).map((s) => s.deniedAttempts)).toEqual([2, 3, 0]);
  });
  it("valid は violations だけで決まる（断られた試みは効かない）", () => {
    const runDir = tmp();
    const attempt = { tool: "Bash", input: "cat x", reason: "sim 以外の命令" };
    persona(runDir, "a", { subs: [], valid: false, status: { deniedAttempts: [attempt] } });
    persona(runDir, "b", { subs: [], valid: true, violations: [attempt], status: { deniedAttempts: [] } });
    expect(collectStats(runDir, content).map((s) => s.valid)).toEqual([true, false]);
  });
  it("表に、断られた試みの件数を、違反とは別に出す", () => {
    const runDir = tmp();
    const attempt = { tool: "Bash", input: "cat x", reason: "sim 以外の命令" };
    persona(runDir, "a", { subs: [], status: { deniedAttempts: [attempt, attempt] } });
    expect(renderSummary(collectStats(runDir, content), "r", "")).toContain(
      "- 断られた試み（許可で止まった・PATH に無くて動かなかった。違反には数えない）: 2 件",
    );
  });
  it("出どころの印のある提出を、表に件数と1行ずつで出す。印が無ければ 0 提出だけ", () => {
    const runDir = tmp();
    persona(runDir, "a", {
      subs: [{ ...sub("x", 1, false), ts: "2026-12-04T00:00:02.000Z", html: "<h1>見出し</h1><section>本文</section>", reflection: "" }],
    });
    jsonl(path.join(runDir, "a", "commands.jsonl"), [
      { ts: "2026-12-04T00:00:01.000Z", argv: ["lesson", "x"], exitCode: 0, output: "見出しは <h1> で書きます" },
    ]);
    persona(runDir, "b", { subs: [] });
    const stats = collectStats(runDir, content);
    expect(stats[0].provenance).toEqual([{ assignmentId: "x", attempt: 1, code: ["section"], reflection: [] }]);
    expect(stats[1].provenance).toEqual([]);
    const text = renderSummary(stats, "r", "");
    expect(text).toContain("- 出どころの印（それまでの sim の出力に無かった語）: 1 提出\n  - x #1: コード section\n");
    expect(text).toMatch(/- 出どころの印（それまでの sim の出力に無かった語）: 0 提出\n(?! {2}- )/);
  });
  it("出どころの印の行は、コードと考察の語を分けて出す", () => {
    const runDir = tmp();
    persona(runDir, "a", {
      subs: [{ ...sub("x", 2, false), html: "<footer>f</footer>", reflection: "パディングを使いました" }],
    });
    expect(renderSummary(collectStats(runDir, content), "r", "")).toContain("  - x #2: コード footer、考察 パディング\n");
  });
  it("課題を増やしても（9日目）コードの変更なしで行が増える", () => {
    expect(ASSIGNMENTS).toContain("fx-09-extra");
    expect(out).toContain("fx-09-extra");
  });
});

describe("writeSummary", () => {
  it("summary.md を書き、--force なしでは上書きしない", () => {
    const root = tmp();
    const runDir = path.join(root, "sim-runs", "r1");
    persona(runDir, "a", { subs: [] });
    expect(writeSummary(root, "r1", content, "", false)).toEqual({ ok: true, file: path.join(runDir, "summary.md") });
    expect(fs.readFileSync(path.join(runDir, "summary.md"), "utf8")).toContain("r1");
    const again = writeSummary(root, "r1", content, "", false);
    expect(again.ok).toBe(false);
    expect(writeSummary(root, "r1", content, "", true).ok).toBe(true);
  });
  it("存在しない run や変な runId は断る", () => {
    const root = tmp();
    expect(writeSummary(root, "nope", content, "", false).ok).toBe(false);
    expect(writeSummary(root, "../x", content, "", false).ok).toBe(false);
  });
});

describe("parseRenderArgs", () => {
  it("フォルダ・png・課題の名前を、cwd から解く", () => {
    expect(parseRenderArgs(["d", "out/a.png", "css-01"], "/w")).toEqual({ dir: "/w/d", out: "/w/out/a.png", assignmentId: "css-01" });
    expect(parseRenderArgs(["/x", "/y.png"], "/w")).toEqual({ dir: "/x", out: "/y.png", assignmentId: null });
  });
  it("引数の数が違う・png でないときは文を返す", () => {
    expect(typeof parseRenderArgs(["d"], "/w")).toBe("string");
    expect(typeof parseRenderArgs(["a", "b.png", "c", "d"], "/w")).toBe("string");
    expect(typeof parseRenderArgs(["d", "o.txt"], "/w")).toBe("string");
  });
});

describe("supervisor.md", () => {
  const text = fs.readFileSync(path.join(FIXTURE_ROOT, "../../../../scripts/sim/prompts/supervisor.md"), "utf8");
  it("必要な語を含む", () => {
    for (const w of ["メンター役", "洗い出し", "transcript.jsonl", "origin: sim", "grader-blind-spots", "{{runId}}", "{{runDir}}", "現実味", "ペルソナ", "81", "nudges.jsonl", "SIM_STATE_DIR", "実在の見出し", "tests/fixtures/solutions", "content/mistakes", "答えを言葉", "sim:render", "10文字以内", "commands.jsonl"]) {
      expect(text).toContain(w);
    }
  });
  it("道具が入れたまちがい（injected）を、学習者のものとして数えないと書いてある", () => {
    for (const w of ["injected", "injected: true", "学習者が自分で打ったものとして数えない", "`Write` と違う"]) expect(text).toContain(w);
  });
  it("全ペルソナのうっかりの7種と、from → to が行ごとであることが書いてある", () => {
    expect(text).toContain("道具が入れたまちがい（全ペルソナ）");
    for (const k of SLIP_KINDS) expect(text).toContain(k);
    expect(text).toContain("行ごと");
  });
  it("skimmer には、節を指さず、必要な文かコードを引用すると書いてある", () => {
    for (const w of ["skimmer のペルソナのときは、節を指さない", "skim-limit", "そのまま引用"]) expect(text).toContain(w);
  });
  it("現実味で、summary.md の出どころの印を1つずつ見ると書いてある", () => {
    for (const w of ["出どころの印", "1つずつ見る", "自分の情報", "基準2の候補"]) expect(text).toContain(w);
  });
  it("content/ src/ tests/ を直すよう言わない（直さないと言う）", () => {
    expect(text).toMatch(/content\/[^\n]*src\/[^\n]*tests\/[^\n]*(編集|直)しない/);
  });
});

describe("notesHeadingMarks", () => {
  it("一覧の名前（id・名前・解説付き）でない ## の見出しを、出た順に、重ねずに返す", () => {
    const notes = "## 全体\n- x\n## fx-01-heading\n## 解説『タグの話』\n## 全体\n### 小さい見出し\n## まとめ\n";
    expect(notesHeadingMarks(notes, content)).toEqual(["全体", "まとめ"]);
  });
  it("見出しが無ければ空", () => {
    expect(notesHeadingMarks("- x\n", content)).toEqual([]);
  });
});

describe("監督の前の印（通知で知った疑い・run の前の考察・notes の見出し）", () => {
  const INJ = { file: "html", line: 1, key: "html:html-drop-slash#0", from: "<h1>a</h1>", to: "<h1>a<h1>" };
  const OUT = "…\n提出するには、次の命令を打ちます: sim submit fx-01-heading fx-01-heading ws2\n";
  function line(o: unknown) {
    return JSON.stringify(o);
  }
  function addTranscript(dir: string) {
    fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ workDir: "/w" }));
    fs.writeFileSync(
      path.join(dir, "transcript.jsonl"),
      [
        line({ type: "assistant", message: { id: "m0", content: [{ type: "tool_use", id: "w0", name: "Write", input: { file_path: "fx-01-heading/reflection.txt", content: "押すと…" } }] } }),
        line({ type: "assistant", message: { id: "m1", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "sim run fx-01-heading fx-01-heading" } }] } }),
        line({ type: "assistant", message: { id: "m1", content: [{ type: "tool_use", id: "w1", name: "Write", input: { file_path: "fx-01-heading/reflection.txt", content: "押したら…" } }] } }),
        line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: OUT }] } }),
        line({ type: "assistant", message: { id: "m2", content: [{ type: "tool_use", id: "t2", name: "Edit", input: { file_path: "/w/fx-01-heading/html", old_string: "<h1>a<h1>", new_string: "<h1>a</h1>" } }] } }),
      ].join("\n") + "\n",
    );
    fs.mkdirSync(path.join(dir, "work"), { recursive: true });
    fs.writeFileSync(path.join(dir, "work", "notes.md"), "## 全体\n- x\n## まとめ\n## fx-01-heading\n");
    jsonl(path.join(dir, "commands.jsonl"), [
      { ts: "t", argv: ["run", "fx-01-heading", "fx-01-heading"], exitCode: 0, output: OUT, injected: [INJ] },
    ]);
  }

  it("collectStats が3つの印を数え、表に出る", () => {
    const runDir = tmp();
    persona(runDir, "a", { subs: [] });
    addTranscript(path.join(runDir, "a"));
    const s = collectStats(runDir, content)[0];
    expect(s.noticeSuspicions).toEqual([{ assignmentId: "fx-01-heading", key: INJ.key, by: "edit" }]);
    expect(s.reflectionsBeforeResult).toEqual(["fx-01-heading"]);
    expect(s.notesHeadingMarks).toEqual(["全体", "まとめ"]);
    const md = renderSummary([s], "r1", "");
    expect(md).toContain("- 通知で知った疑い（入れたまちがいに、そのファイルを読む前に触れた）: 1 件");
    expect(md).toContain(`  - fx-01-heading ${INJ.key}（edit）`);
    expect(md).toContain("- run の出力から書き直した（監督が確かめる）: 0 件");
    expect(md).toContain("- 結果の前に書いた考察: 1 課題（fx-01-heading）");
    expect(md).not.toContain("run と同じ発言の考察");
    expect(md).toContain("- notes の見出しで、一覧の名前でないもの: 2（「全体」、「まとめ」）");
  });

  it("直したものを、読んで直した・読まずに書き直した・残ったに分ける（A+B+C=N）。transcript が無ければ「直した」1つの数", () => {
    const runDir = tmp();
    persona(runDir, "a", { subs: [] });
    const dir = path.join(runDir, "a");
    const OUT2 = "…\n提出するには、次の命令を打ちます: sim submit fx-01-heading fx-01-heading ws3\n";
    const OUT3 = "…\n提出するには、次の命令を打ちます: sim submit fx-02-x fx-02-x ws4\n";
    const slip1 = { file: "html", line: 1, key: "html:html-drop-slash#0", from: "<h1>a</h1>", to: "<h1>a<h1>" };
    const slip2 = { file: "css", line: 1, key: "css:css-drop-brace#0", from: "h1 { }", to: "h1 { " };
    const slip3 = { file: "html", line: 1, key: "html:html-h1-hl#0", from: "<h1>b</h1>", to: "<hl>b</h1>" };
    const ime = { file: "html", line: 2, key: "html:ん<#0", from: "<", to: "＜" };
    const use = (name: string, id: string, input: Record<string, unknown>, m: string) =>
      line({ type: "assistant", message: { id: m, content: [{ type: "tool_use", id, name, input }] } });
    const res = (id: string, text: string) => line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: text }] } });
    fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ workDir: "/w" }));
    fs.writeFileSync(
      path.join(dir, "transcript.jsonl"),
      [
        use("Bash", "b1", { command: "sim run fx-01-heading fx-01-heading" }, "m1"),
        res("b1", OUT2),
        use("Read", "r1", { file_path: "/w/fx-01-heading/html" }, "m2"),
        use("Write", "w1", { file_path: "/w/fx-01-heading/html", content: "<h1>a</h1>\n<p>x</p>" }, "m3"),
        use("Bash", "b2", { command: "sim run fx-02-x fx-02-x" }, "m4"),
        res("b2", OUT3),
        use("Write", "w2", { file_path: "/w/fx-02-x/html", content: "<h1>b</h1>" }, "m5"),
      ].join("\n") + "\n",
    );
    jsonl(path.join(dir, "commands.jsonl"), [
      { ts: "t", argv: ["run", "fx-01-heading", "fx-01-heading"], exitCode: 0, output: OUT2, injected: [slip1, slip2, ime] },
      { ts: "t", argv: ["run", "fx-02-x", "fx-02-x"], exitCode: 0, output: OUT3, injected: [slip3] },
    ]);
    fs.writeFileSync(
      path.join(dir, "state.json"),
      JSON.stringify({
        imeMistakes: {},
        slips: {
          "fx-01-heading": { kind: "html-drop-slash", file: "html", key: slip1.key, after: slip1.to, fixed: true },
          "fx-02-x": { kind: "html-h1-hl", file: "html", key: slip3.key, after: slip3.to, fixed: true },
        },
      }),
    );
    const st = collectStats(runDir, content)[0];
    expect([st.slipsInjected, st.slipsFixed, st.slipsFixedUnread]).toEqual([3, 2, 1]);
    expect(renderSummary([st], "r", "")).toContain(
      "- 道具が入れたまちがい: 全角 1 か所（読んで直した 0・読まずに書き直した 0・残った（2回目の提出までに直っていない） 1）、うっかり 3 件（読んで直した 1・読まずに書き直した 1・残った 1）\n" +
        "  - 読まずに書き直した: fx-02-x html:html-h1-hl#0\n",
    );
    fs.rmSync(path.join(dir, "transcript.jsonl"));
    expect(renderSummary(collectStats(runDir, content), "r", "")).toContain("全角 1 か所（直した 0）、うっかり 3 件（直した 2）\n");
  });

  it("write-symptom は通知の疑いの件数に入れず、別の行に出す", () => {
    const runDir = tmp();
    persona(runDir, "a", { subs: [] });
    const s = collectStats(runDir, content)[0];
    const md = renderSummary([{ ...s, noticeSuspicions: [{ assignmentId: "a1", key: "k", by: "write-symptom" }] }], "r1", "");
    expect(md).toContain("通知で知った疑い（入れたまちがいに、そのファイルを読む前に触れた）: 0 件");
    expect(md).toContain("- run の出力から書き直した（監督が確かめる）: 1 件\n  - a1 k（write（run の出力に症状あり。監督が確かめる））");
  });

  it("transcript.jsonl・notes.md の無いペルソナは、3つとも 0 で、表が書ける", () => {
    const runDir = tmp();
    persona(runDir, "a", { subs: [] });
    const s = collectStats(runDir, content)[0];
    expect(s.noticeSuspicions).toEqual([]);
    expect(s.reflectionsBeforeResult).toEqual([]);
    expect(s.notesHeadingMarks).toEqual([]);
    const md = renderSummary([s], "r1", "");
    expect(md).toContain("通知で知った疑い（入れたまちがいに、そのファイルを読む前に触れた）: 0 件");
    expect(md).toContain("- 結果の前に書いた考察: 0 課題\n");
    expect(md).toContain("- notes の見出しで、一覧の名前でないもの: 0\n");
  });
});
