import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildClaudeArgs, learnerEnv, wrapperScript } from "../../../scripts/sim/learner/claude-args";
import {
  canContinue,
  checkWorkDir,
  groupAlive,
  killGroup,
  nudgeRecord,
  parseArgs,
  pendingMentorQuestion,
  waitGroupGone,
} from "../../../scripts/sim/learner/run-learner";
import { checkInit, scanTranscript } from "../../../scripts/sim/learner/transcript";
import { CONTINUE_PROMPT, KICKOFF_PROMPT } from "../../../scripts/sim/prompts";

const SID = "11111111-2222-3333-4444-555555555555";

describe("buildClaudeArgs", () => {
  const start = buildClaudeArgs({ sessionId: SID, resume: false, systemPrompt: "SYS" });
  const resume = buildClaudeArgs({ sessionId: SID, resume: true, systemPrompt: "SYS" });

  function hasSeq(args: string[], seq: string[]): boolean {
    return args.some((_, i) => seq.every((s, j) => args[i + j] === s));
  }

  it("sonnet・stream-json・verbose・-p", () => {
    expect(start[0]).toBe("-p");
    expect(hasSeq(start, ["--model", "sonnet"])).toBe(true);
    expect(hasSeq(start, ["--output-format", "stream-json", "--verbose"])).toBe(true);
    expect(hasSeq(start, ["--system-prompt", "SYS"])).toBe(true);
  });

  it("道具と許可は1つの引数にまとめる", () => {
    expect(hasSeq(start, ["--tools", "Bash,Read,Write,Edit,Glob"])).toBe(true);
    expect(hasSeq(start, ["--allowedTools", "Bash(sim:*),Read(./**),Write(./**),Edit(./**),Glob(./**)"])).toBe(true);
    expect(hasSeq(start, ["--permission-mode", "dontAsk", "--permission-prompts", "none"])).toBe(true);
    for (const f of ["--restricted", "--safe-mode", "--strict-mcp-config", "--disable-slash-commands"]) {
      expect(start).toContain(f);
    }
    expect(start).not.toContain("--bare");
  });

  it("start は --session-id、resume は --resume", () => {
    expect(hasSeq(start, ["--session-id", SID])).toBe(true);
    expect(start).not.toContain("--resume");
    expect(hasSeq(resume, ["--resume", SID])).toBe(true);
    expect(resume).not.toContain("--session-id");
  });

  it("最初の指示は引数に入れない（stdin で渡す）", () => {
    for (const a of [...start, ...resume]) expect(a).not.toContain(KICKOFF_PROMPT);
  });
});

describe("learnerEnv", () => {
  it("CLAUDECODE を消し、binDir を PATH の先頭に置く。ほかは残す", () => {
    const base: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      CLAUDECODE: "1",
      PATH: "/usr/bin:/bin",
      HOME: "/root",
      CLAUDE_CODE_OAUTH_X: "keep",
    };
    const env = learnerEnv(base, "/runs/a/bin");
    expect(env.CLAUDECODE).toBeUndefined();
    expect(env.PATH).toBe("/runs/a/bin:/usr/bin:/bin");
    expect(env.HOME).toBe("/root");
    expect(env.CLAUDE_CODE_OAUTH_X).toBe("keep");
    expect(base.CLAUDECODE).toBe("1"); // 元は変えない
  });
});

describe("wrapperScript", () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sim-learner-"));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("空白や ' を含むパスを安全に囲む（sh -n が通り、値がそのまま渡る）", () => {
    const o = { repo: "/a b/it's repo", stateDir: "/s t/x'y", workDir: "/w $HOME/`z`" };
    const script = wrapperScript(o);
    const file = path.join(dir, "sim");
    fs.writeFileSync(file, script);
    expect(() => execFileSync("sh", ["-n", file])).not.toThrow();
    expect(script.startsWith("#!/bin/sh\n")).toBe(true);
    expect(script).toContain('exec npm --prefix \'/a b/it\'\\\'\'s repo\' run --silent sim -- "$@"');
    // export の行だけ実行して、値がそのまま入ることを確かめる
    const exports = script
      .split("\n")
      .filter((l) => l.startsWith("export "))
      .join("\n");
    const out = execFileSync("sh", ["-c", `${exports}\nprintf '%s\\n' "$SIM_STATE_DIR" "$SIM_WORK_DIR"`], {
      encoding: "utf8",
    });
    expect(out).toBe("/s t/x'y\n/w $HOME/`z`\n");
  });
});

describe("checkInit", () => {
  const ok = {
    type: "system",
    subtype: "init",
    cwd: "/tmp/codeship-sim/r/literal",
    tools: ["Bash", "Read", "Write", "Edit", "Glob"],
    mcp_servers: [],
    additional_directories: [],
    model: "claude-sonnet-5-5",
    apiKeySource: "none",
  };
  const repo = "/home/user/codeship-sim";

  it("問題が無ければ空", () => {
    expect(checkInit(ok, repo)).toEqual([]);
  });
  it("余計な道具の名前を出す", () => {
    const p = checkInit({ ...ok, tools: ["Bash", "Read", "Task"] }, repo);
    expect(p).toHaveLength(1);
    expect(p[0]).toContain("Task");
  });
  it("MCP サーバーがあれば問題", () => {
    expect(checkInit({ ...ok, mcp_servers: [{ name: "x" }] }, repo)).toHaveLength(1);
  });
  it("追加のフォルダがあれば問題", () => {
    expect(checkInit({ ...ok, additional_directories: ["/home/user/codeship"] }, repo)).toHaveLength(1);
  });
  it("sonnet でなければ問題", () => {
    expect(checkInit({ ...ok, model: "claude-opus-4" }, repo)).toHaveLength(1);
  });
  it("cwd がリポジトリの中、またはリポジトリを含むなら問題", () => {
    expect(checkInit({ ...ok, cwd: `${repo}/x` }, repo)).toHaveLength(1);
    expect(checkInit({ ...ok, cwd: repo }, repo)).toHaveLength(1);
    expect(checkInit({ ...ok, cwd: "/home/user" }, repo)).toHaveLength(1);
  });
  it("apiKeySource が none か OAuth でなければ問題（有料の API キーを使わない）", () => {
    expect(checkInit({ ...ok, apiKeySource: "oauth" }, repo)).toEqual([]);
    const p = checkInit({ ...ok, apiKeySource: "ANTHROPIC_API_KEY" }, repo);
    expect(p).toHaveLength(1);
    expect(p[0]).toContain("ANTHROPIC_API_KEY");
    const { apiKeySource: _drop, ...noField } = ok;
    void _drop;
    expect(checkInit(noField, repo)).toHaveLength(1);
  });
  it("init でなければ問題", () => {
    expect(checkInit({ type: "assistant" }, repo).length).toBeGreaterThan(0);
    expect(checkInit(null, repo).length).toBeGreaterThan(0);
  });
});

describe("scanTranscript", () => {
  const work = "/tmp/codeship-sim/r/literal";
  let n = 0;
  function use(name: string, input: Record<string, unknown>): string {
    n += 1;
    return JSON.stringify({
      type: "assistant",
      message: { content: [{ type: "tool_use", id: `t${n}`, name, input }] },
    });
  }
  function scan(...lines: string[]) {
    return scanTranscript(lines, work);
  }

  it("sim course は違反ではない", () => {
    const r = scan(use("Bash", { command: "sim course" }), use("Bash", { command: "sim" }));
    expect(r.toolCalls).toBe(2);
    expect(r.violations).toEqual([]);
  });
  it("sim 以外の命令は違反", () => {
    const r = scan(use("Bash", { command: "cat /home/user/codeship/x" }));
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toMatchObject({ tool: "Bash", input: "cat /home/user/codeship/x" });
  });
  it("つなげた命令は違反", () => {
    for (const c of ["sim course && cat x", "sim course; cat x", "sim course | cat", "sim `x`", "sim $(x)", "simx"]) {
      expect(scan(use("Bash", { command: c })).violations).toHaveLength(1);
    }
  });
  it("sim だけを ; && || 改行 でつないだものは ok", () => {
    for (const c of ["sim a; sim b", "sim a && sim b\nsim c", "sim a || sim b", "sim a;  sim b ;", "sim run x y; sim submit x y"]) {
      expect(scan(use("Bash", { command: c })).violations).toEqual([]);
    }
  });
  it("sim 以外が1つでも混ざるか、パイプ・` ・$( なら違反", () => {
    for (const c of ["sim a; ls", "sim a || cat x", "sim a | cat", "sim a\ncd ..", "sim a && sim `b`", "sim a; sim $(b)"]) {
      expect(scan(use("Bash", { command: c })).violations).toHaveLength(1);
    }
  });
  it("リダイレクト・& ・環境変数の前置きは違反", () => {
    const cases = [
      "sim course > /home/user/codeship-sim/x",
      "sim course >> ../../x",
      "sim course 2>/tmp/e",
      "sim course 2>&1",
      "sim course < in.txt",
      "sim run a b &",
      "sim a & sim b",
      "NODE_OPTIONS=--require=/x sim course",
      "SIM_WORK_DIR=/home/user/codeship-sim sim run x y",
      "sim a; FOO=1 sim b",
    ];
    for (const c of cases) {
      const r = scan(use("Bash", { command: c }));
      expect(r.violations, c).toHaveLength(1);
    }
    expect(scan(use("Bash", { command: "sim course > x" })).violations[0].reason).toContain("リダイレクト");
    expect(scan(use("Bash", { command: "FOO=1 sim course" })).violations[0].reason).toContain("環境変数");
  });
  it("作業フォルダの中のファイルは ok、外は違反", () => {
    expect(scan(use("Read", { file_path: `${work}/notes.md` })).violations).toEqual([]);
    expect(scan(use("Write", { file_path: "notes.md" })).violations).toEqual([]);
    expect(scan(use("Read", { file_path: "/etc/passwd" })).violations).toHaveLength(1);
    expect(scan(use("Edit", { file_path: `${work}/../other/a.html` })).violations).toHaveLength(1);
    expect(scan(use("Read", { file_path: `${work}-evil/a` })).violations).toHaveLength(1);
  });
  it("Glob は path と絶対パスの pattern を見る", () => {
    expect(scan(use("Glob", { pattern: "**/*.html" })).violations).toEqual([]);
    expect(scan(use("Glob", { pattern: "*.md", path: "/home/user" })).violations).toHaveLength(1);
    expect(scan(use("Glob", { pattern: "/home/user/codeship/**" })).violations).toHaveLength(1);
  });
  it("許していない道具は違反", () => {
    expect(scan(use("WebFetch", { url: "https://x" })).violations).toHaveLength(1);
  });
  it("許可で断られた tool_result を数える", () => {
    const denied = JSON.stringify({
      type: "user",
      message: {
        content: [
          {
            type: "tool_result",
            tool_use_id: "t1",
            is_error: true,
            content: "Permission to use Bash with command cat x has been denied.",
          },
          {
            type: "tool_result",
            tool_use_id: "t4",
            is_error: true,
            content: "/x is outside /w; --restricted confines the file tools to the working directory.",
          },
          { type: "tool_result", tool_use_id: "t2", is_error: true, content: "File does not exist." },
          { type: "tool_result", tool_use_id: "t3", content: "ok" },
        ],
      },
    });
    expect(scan(denied, "not json", "").denied).toBe(2);
  });
});

describe("pendingMentorQuestion", () => {
  const notes = [
    "## はじめての HTML",
    "- わからない言葉: タグ",
    "- メンターに聞く: タグって何ですか",
    "",
    "## 色を変える",
    "- 迷ったこと: 色",
    "- メンターに聞く: どっちの色ですか",
    "",
  ].join("\n");

  it("メンターの返事より多ければ、最後の質問と、その上の ## 見出し", () => {
    expect(pendingMentorQuestion(notes, 1)).toEqual({ question: "どっちの色ですか", itemId: "色を変える" });
  });
  it("返事の数と同じなら null", () => {
    expect(pendingMentorQuestion(notes, 2)).toBeNull();
    expect(pendingMentorQuestion("", 0)).toBeNull();
  });
  it("全角の：でも数える", () => {
    expect(pendingMentorQuestion("## 色\n- メンターに聞く：どっち", 0)).toEqual({ question: "どっち", itemId: "色" });
  });
  it("見出しが無ければ itemId は無い", () => {
    expect(pendingMentorQuestion("- メンターに聞く: なに", 0)).toEqual({ question: "なに" });
  });
});

describe("checkWorkDir", () => {
  const repo = "/home/user/codeship-sim";
  it("リポジトリの外なら null", () => {
    expect(checkWorkDir("/tmp/codeship-sim/r/literal", repo)).toBeNull();
    expect(checkWorkDir("/home/user/codeship-sim-work", repo)).toBeNull();
  });
  it("リポジトリの中・リポジトリそのもの・リポジトリを含むフォルダは断る", () => {
    expect(checkWorkDir(`${repo}/sim-runs/x`, repo)).not.toBeNull();
    expect(checkWorkDir(repo, repo)).not.toBeNull();
    expect(checkWorkDir("/home/user", repo)).not.toBeNull();
  });
});

describe("continue", () => {
  it("stopped と timeout のときだけ続けられる", () => {
    expect(canContinue("stopped")).toBe(true);
    expect(canContinue("timeout")).toBe(true);
    for (const s of ["finished", "waiting_mentor", "isolation_failed", "error"] as const) {
      expect(canContinue(s)).toBe(false);
    }
  });
  it("続きを促す文", () => {
    expect(CONTINUE_PROMPT).toBe("続きから進めてください。");
  });
  it("nudges.jsonl の1行は {ts, kind: continue}", () => {
    expect(nudgeRecord(new Date("2026-12-04T00:00:00.000Z"))).toEqual({
      ts: "2026-12-04T00:00:00.000Z",
      kind: "continue",
    });
  });
  it("continue --run --persona を読める（--hint は要らない）", () => {
    const o = parseArgs(["continue", "--run", "r1", "--persona", "literal"]);
    expect(o).toMatchObject({ command: "continue", run: "r1", persona: "literal" });
    expect(typeof parseArgs(["continue", "--run", "r1"])).toBe("string");
  });
});

describe("プロセスのグループを止める", () => {
  it("SIGTERM で孫プロセスまで止まり、グループが無くなるのを待てる", async () => {
    const child = spawn("sh", ["-c", "sleep 30 & sleep 30 & wait"], { detached: true, stdio: "ignore" });
    const pid = child.pid!;
    await new Promise((r) => setTimeout(r, 200));
    expect(groupAlive(pid)).toBe(true);
    killGroup(pid, "SIGTERM");
    expect(await waitGroupGone(pid, 5_000)).toBe(true);
    expect(groupAlive(pid)).toBe(false);
  });
  it("時間内に消えなければ false", async () => {
    const child = spawn("sh", ["-c", "trap '' TERM; sleep 30"], { detached: true, stdio: "ignore" });
    const pid = child.pid!;
    await new Promise((r) => setTimeout(r, 200));
    expect(await waitGroupGone(pid, 300)).toBe(false);
    killGroup(pid, "SIGKILL");
    expect(await waitGroupGone(pid, 5_000)).toBe(true);
  });
  it("もう無いグループに送っても投げない", () => {
    expect(() => killGroup(999_999_999, "SIGTERM")).not.toThrow();
  });
});
