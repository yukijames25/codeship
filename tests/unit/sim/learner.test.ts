import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildClaudeArgs, findExecutable, learnerEnv, sessionModel, wrapperScript } from "../../../scripts/sim/learner/claude-args";
import { loadSimContent } from "../../../scripts/sim/content";
import {
  TESTED_CLAUDE_VERSION,
  canContinue,
  checkWorkDir,
  clearStaleLock,
  claudeVersionWarning,
  decideState,
  parseClaudeVersion,
  resolveItemId,
  groupAlive,
  killGroup,
  learnerBinDir,
  nudgeRecord,
  parseArgs,
  type Options,
  pendingMentorQuestion,
  waitGroupGone,
} from "../../../scripts/sim/learner/run-learner";
import { checkInit, hasInit, isInside, scanTranscript, transcriptItems } from "../../../scripts/sim/learner/transcript";
import { SAME_SHELL_MESSAGE, SAME_TURN_MESSAGE } from "../../../scripts/sim/same-turn";
import { CONTINUE_PROMPT, KICKOFF_PROMPT } from "../../../scripts/sim/prompts";
import { shellKeyOf } from "../../../scripts/sim/app";
import { transcriptLines } from "./helpers/transcript-lines";

const SID = "11111111-2222-3333-4444-555555555555";

describe("sim:learner --model", () => {
  const base = ["start", "--run", "r3", "--persona", "ime"];
  it("start は --model を受け、既定は sonnet", () => {
    expect((parseArgs(base) as Options).model).toBe("sonnet");
    expect((parseArgs([...base, "--model", "haiku"]) as Options).model).toBe("haiku");
    expect(typeof parseArgs([...base, "--model", "gpt"])).toBe("string");
  });
  it("resume・continue は --model を受けない", () => {
    expect(typeof parseArgs(["continue", "--run", "r3", "--persona", "ime", "--model", "haiku"])).toBe("string");
    expect(typeof parseArgs(["resume", "--run", "r3", "--persona", "ime", "--hint", "h", "--model", "haiku"])).toBe(
      "string",
    );
  });
});

describe("sessionModel", () => {
  it("無い・知らないモデルは sonnet、haiku は haiku", () => {
    expect(sessionModel({})).toBe("sonnet");
    expect(sessionModel({ model: "gpt" })).toBe("sonnet");
    expect(sessionModel({ model: "haiku" })).toBe("haiku");
  });
});

describe("buildClaudeArgs", () => {
  const start = buildClaudeArgs({ sessionId: SID, resume: false, systemPrompt: "SYS", model: "sonnet" });
  const resume = buildClaudeArgs({ sessionId: SID, resume: true, systemPrompt: "SYS", model: "sonnet" });

  function hasSeq(args: string[], seq: string[]): boolean {
    return args.some((_, i) => seq.every((s, j) => args[i + j] === s));
  }

  it("sonnet・stream-json・verbose・-p", () => {
    expect(start[0]).toBe("-p");
    expect(hasSeq(start, ["--model", "sonnet"])).toBe(true);
    expect(hasSeq(start, ["--output-format", "stream-json", "--verbose"])).toBe(true);
    expect(hasSeq(start, ["--system-prompt", "SYS"])).toBe(true);
  });

  it("--model は引数のモデルになる（haiku でも、他の制限は同じ）", () => {
    const haiku = buildClaudeArgs({ sessionId: SID, resume: false, systemPrompt: "SYS", model: "haiku" });
    expect(haiku).toEqual(expect.arrayContaining(["--model", "haiku"]));
    expect(haiku).not.toContain("sonnet");
    expect(haiku.filter((a) => a === "--model")).toHaveLength(1);
    expect(haiku).toContain("--safe-mode");
    expect(haiku).not.toContain("--bare");
  });

  it("道具と許可は1つの引数にまとめる", () => {
    expect(hasSeq(start, ["--tools", "Bash,Read,Write,Edit,Glob"])).toBe(true);
    // Write(./**)・Edit(./**) だと、cwd へのリダイレクト（echo a > x）も通る。--restricted が cwd に閉じこめる
    expect(hasSeq(start, ["--allowedTools", "Bash(sim:*),Read(./**),Write,Edit,Glob(./**)"])).toBe(true);
    expect(hasSeq(start, ["--permission-mode", "dontAsk", "--permission-prompts", "none"])).toBe(true);
    for (const f of ["--restricted", "--safe-mode", "--strict-mcp-config", "--disable-slash-commands"]) {
      expect(start).toContain(f);
    }
    expect(start).not.toContain("--bare");
  });

  it("ファイルを読み書きする Bash の命令は --disallowedTools で断る", () => {
    const i = start.indexOf("--disallowedTools");
    expect(i).toBeGreaterThan(0);
    const denied = start[i + 1].split(",");
    for (const c of ["cat", "echo", "printf", "tee", "ls", "cd", "grep", "find", "head", "tail", "sed", "pwd", "true", "type", "test", "help", "history", "builtin", ".", "command", "[["]) {
      expect(denied).toContain(`Bash(${c}:*)`);
    }
    // 読み取りだけの命令（r5 で sleep が dontAsk で通り、PATH に無くて exit 127 になった）
    const readOnly = ["sleep", "wait", "date", "which", "whoami", "wc", "sort", "uniq", "diff", "stat", "file", "env", "printenv", "id", "uname", "basename", "dirname", "realpath", "readlink"];
    for (const c of readOnly) expect(denied).toContain(`Bash(${c}:*)`);
    expect(denied.some((d) => d.startsWith("Bash(sim"))).toBe(false);
    expect(resume).toContain("--disallowedTools");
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
  it("CLAUDECODE を消し、PATH は binDir だけにする（sim 以外の命令が見つからない）。ほかは残す", () => {
    const base: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      CLAUDECODE: "1",
      PATH: "/usr/bin:/bin",
      HOME: "/root",
      CLAUDE_CODE_OAUTH_X: "keep",
    };
    const env = learnerEnv(base, "/runs/a/bin");
    expect(env.CLAUDECODE).toBeUndefined();
    expect(env.PATH).toBe("/runs/a/bin");
    expect(env.HOME).toBe("/root");
    expect(env.CLAUDE_CODE_OAUTH_X).toBe("keep");
    expect(base.CLAUDECODE).toBe("1"); // 元は変えない
  });
  it("Claude 以外の鍵・トークンは渡さない", () => {
    const secrets = [
      "GH_TOKEN",
      "GITHUB_TOKEN",
      "GH_ENTERPRISE_TOKEN",
      "NPM_TOKEN",
      "SUPABASE_URL",
      "SUPABASE_ANON_KEY",
      "VERCEL_ORG_ID",
      "AWS_ACCESS_KEY_ID",
      "AWS_SECRET_ACCESS_KEY",
      "AWS_CA_BUNDLE",
      "CLOUDSDK_AUTH_ACCESS_TOKEN",
      "STRIPE_SECRET",
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "DB_PASSWORD",
      "db_password",
    ];
    const base: NodeJS.ProcessEnv = { NODE_ENV: "test", PATH: "/bin" };
    for (const k of secrets) base[k] = "secret";
    const env = learnerEnv(base, "/b");
    for (const k of secrets) expect(env[k], k).toBeUndefined();
  });
  it("Claude Code のログインに要るものは残す", () => {
    const keep = [
      "CLAUDE_CODE_OAUTH_TOKEN",
      "CLAUDE_SESSION_INGRESS_TOKEN_FILE",
      "CLAUDE_CODE_MESSAGING_TOKEN",
      "ANTHROPIC_BASE_URL",
      "ANTHROPIC_AUTH_TOKEN",
      "HOME",
      "XDG_CONFIG_HOME",
      "XDG_DATA_DIRS",
      "HTTPS_PROXY",
      "https_proxy",
      "NO_PROXY",
      "NODE_EXTRA_CA_CERTS",
      "SSL_CERT_FILE",
      "MAX_THINKING_TOKENS",
    ];
    const base: NodeJS.ProcessEnv = { NODE_ENV: "test", PATH: "/bin" };
    for (const k of keep) base[k] = "v";
    const env = learnerEnv(base, "/b");
    for (const k of keep) expect(env[k], k).toBe("v");
  });
});

describe("wrapperScript", () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sim-learner-"));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("空白や ' を含むパスを安全に囲む（sh -n が通り、値がそのまま渡る）", () => {
    const o = {
      repo: "/a b/it's repo",
      stateDir: "/s t/x'y",
      workDir: "/w $HOME/`z`",
      npm: "/opt/node bin/npm",
      hostPath: "/usr/bin:/b'in",
      persona: "literal",
    };
    const script = wrapperScript(o);
    const file = path.join(dir, "sim");
    fs.writeFileSync(file, script);
    expect(() => execFileSync("sh", ["-n", file])).not.toThrow();
    expect(script.startsWith("#!/bin/sh\n")).toBe(true);
    expect(script).toContain('exec \'/opt/node bin/npm\' --prefix \'/a b/it\'\\\'\'s repo\' run --silent sim -- "$@"');
    // export の行だけ実行して、値がそのまま入ることを確かめる
    const exports = script
      .split("\n")
      .filter((l) => l.startsWith("export "))
      .join("\n");
    const out = execFileSync("/bin/sh", ["-c", `${exports}\nprintf '%s\\n' "$SIM_STATE_DIR" "$SIM_WORK_DIR" "$PATH"`], {
      encoding: "utf8",
    });
    expect(out).toBe("/s t/x'y\n/w $HOME/`z`\n/usr/bin:/b'in\n");
  });

  it("sim を呼んだシェルの PID を SIM_SHELL_PID で sim に渡す", () => {
    const script = wrapperScript({ repo: "/r", stateDir: "/s", workDir: "/w", npm: "/n", hostPath: "/p", persona: "skimmer" });
    expect(script).toContain('export SIM_SHELL_PID="$PPID"\n');
  });

  it("呼ばれた時刻（ms）を SIM_CALLED_AT で渡す。PATH の行のあと、exec の前", () => {
    const script = wrapperScript({ repo: "/r", stateDir: "/s", workDir: "/w", npm: "/n", hostPath: "/p", persona: "skimmer" });
    const lines = script.split("\n");
    const at = lines.indexOf('export SIM_CALLED_AT="$(date +%s%3N)"');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeGreaterThan(lines.findIndex((l) => l.startsWith("export PATH=")));
    expect(at).toBeLessThan(lines.findIndex((l) => l.startsWith("exec ")));
  });

  it("ペルソナを SIM_PERSONA で sim に渡す", () => {
    const script = wrapperScript({ repo: "/r", stateDir: "/s", workDir: "/w", npm: "/n", hostPath: "/p", persona: "skimmer" });
    expect(script).toContain("export SIM_PERSONA='skimmer'\n");
  });
});

describe("shellKeyOf", () => {
  const statOf = (name: string) => `123 (${name}) S 1 ` + "0 ".repeat(17) + "4567 8 9";
  const stat = statOf("bash");
  it("PID と /proc/<pid>/stat の22番目の欄（開始時刻）を組にする", () => {
    expect(shellKeyOf("123", () => "123 (bash) S 1 " + "0 ".repeat(17) + "4567 8 9")).toBe("123:4567");
  });
  it("親がシェル（bash・sh・dash・zsh）のときだけ。それ以外（exec されて node や claude が親）なら null", () => {
    for (const name of ["bash", "sh", "dash", "zsh"]) expect(shellKeyOf("123", () => statOf(name)), name).toBe("123:4567");
    // 名前の欄に空白や ) があっても読みちがえない（シェルではないので null）
    for (const name of ["node", "claude", "ba sh)", "MainThread"]) expect(shellKeyOf("123", () => statOf(name)), name).toBeNull();
  });
  it("exec された命令の親（bash -c の最後の命令）はシェルでないので null。シェルが親なら key になる", async () => {
    if (!fs.existsSync("/proc/self/stat")) return;
    // bash -c は最後の命令を exec するので、sh の $PPID はこのテスト（node）になる
    const ppid = execFileSync("bash", ["-c", "sh -c 'echo $PPID'"], { encoding: "utf8" }).trim();
    expect(ppid).toBe(String(process.pid));
    expect(shellKeyOf(ppid)).toBeNull();
    const shell = spawn("bash", ["-c", "sleep 5; true"], { stdio: "ignore" });
    try {
      await new Promise((r) => setTimeout(r, 100));
      expect(shellKeyOf(String(shell.pid))).toMatch(new RegExp(`^${shell.pid}:[0-9]+$`));
    } finally {
      shell.kill();
    }
  });
  it("読めない・PID が無い・数字でないなら null", () => {
    expect(shellKeyOf("123", () => null)).toBeNull();
    expect(shellKeyOf("123", () => "garbage")).toBeNull();
    expect(shellKeyOf(undefined, () => stat)).toBeNull();
    expect(shellKeyOf("", () => stat)).toBeNull();
    expect(shellKeyOf("../1", () => stat)).toBeNull();
  });
  it("既定では /proc から読む。無い PID なら null", () => {
    expect(shellKeyOf("999999999")).toBeNull();
  });
});

describe("findExecutable", () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sim-which-"));
    fs.mkdirSync(path.join(dir, "a"));
    fs.mkdirSync(path.join(dir, "b"));
    fs.writeFileSync(path.join(dir, "a", "tool"), "x"); // 実行できない
    fs.writeFileSync(path.join(dir, "b", "tool"), "#!/bin/sh\n", { mode: 0o755 });
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("PATH の順に、実行できる最初のものを絶対パスで返す。無ければ null", () => {
    const p = `${dir}/a:${dir}/b`;
    expect(findExecutable("tool", p)).toBe(path.join(dir, "b", "tool"));
    expect(findExecutable("nothing", p)).toBeNull();
    expect(findExecutable("tool", undefined)).toBeNull();
  });
});

describe("learnerBinDir", () => {
  it("作業用のフォルダの隣（中ではない）", () => {
    const work = "/tmp/codeship-sim/r1/literal";
    expect(learnerBinDir(work)).toBe("/tmp/codeship-sim/r1/literal-bin");
    expect(isInside(learnerBinDir(work), work)).toBe(false);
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

  it("モデルは引数のものを見る（既定は sonnet）", () => {
    expect(checkInit({ ...ok, model: "claude-haiku-5-5" }, repo, "haiku")).toEqual([]);
    const p = checkInit({ ...ok, model: "claude-haiku-5-5" }, repo);
    expect(p).toContainEqual(expect.stringContaining("sonnet"));
    expect(checkInit({ ...ok, model: "claude-sonnet-5-5" }, repo, "haiku")).toContainEqual(
      expect.stringContaining("haiku"),
    );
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
  const { use, result, lastId } = transcriptLines();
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
  it("sim だけでも ; && || 改行 でつないだものは違反（1回に1つ）", () => {
    for (const c of ["sim a; sim b", "sim a && sim b\nsim c", "sim a || sim b", "sim a;  sim b ;", "sim run x y; sim submit x y", "sim course;"]) {
      const r = scan(use("Bash", { command: c }));
      expect(r.violations, c).toHaveLength(1);
      expect(r.violations[0].reason, c).toContain("つない");
    }
  });
  it("前後の空白・最後の改行だけなら、つないだことにしない", () => {
    expect(scan(use("Bash", { command: "  sim course\n" })).violations).toEqual([]);
  });
  it("違反が無ければ valid、1件でもあれば valid でない", () => {
    expect(scan(use("Bash", { command: "sim course" })).valid).toBe(true);
    expect(scan(use("Bash", { command: "sim course" }), use("Bash", { command: "ls" })).valid).toBe(false);
    expect(scan().valid).toBe(true);
  });
  it("sim 以外が1つでも混ざるか、パイプ・` ・$( なら違反", () => {
    for (const c of ["sim a; ls", "sim a || cat x", "sim a | cat", "sim a\ncd ..", "sim a && sim `b`", "sim a; sim $(b)"]) {
      expect(scan(use("Bash", { command: c })).violations).toHaveLength(1);
    }
  });
  it("$ で変数を使うと違反", () => {
    for (const c of ["sim lesson $GH_TOKEN", "sim lesson ${HOME}", "sim a; sim $X"]) {
      const r = scan(use("Bash", { command: c }));
      expect(r.violations, c).toHaveLength(1);
      expect(r.violations[0].reason).toContain("$");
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
  it("ワイルドカード・/ から始まる引数・. ・command・[[ ・PATH= は違反", () => {
    const cases: [string, string][] = [
      ["sim lesson /home/user/codeship/*", "ワイルドカード"],
      ["sim lesson day1-?", "ワイルドカード"],
      ["sim lesson [ab]", "ワイルドカード"],
      ["sim run a /home/user/codeship", "/ から始まる"],
      ["sim lesson ~/x", "/ から始まる"],
      ["sim lesson ../../home/user/codeship", ".."],
      ["sim run a ..", ".."],
      ['sim run a "../x"', ".."],
      ["sim run a '..'", ".."],
      ['sim run a "/x"', "/ から始まる"],
      [". /home/user/codeship/package.json", "組み込みの命令"],
      ["command -p cat /home/user/codeship/package.json", "組み込みの命令"],
      ["[[ -f /home/user/codeship/package.json ]]", "組み込みの命令"],
      ["PATH=/usr/bin nl /home/user/codeship/package.json", "環境変数"],
      ["/bin/cat /home/user/codeship/package.json", "sim 以外"],
    ];
    for (const [c, reason] of cases) {
      const r = scan(use("Bash", { command: c }));
      expect(r.violations, c).toHaveLength(1);
      expect(r.violations[0].reason, c).toContain(reason);
    }
    for (const ok of ["sim lesson day1-html 2", "sim run a1 ./a1", "sim try day3-css 1 ex1", "sim run a1 a1/x..y", 'sim run a1 "a1/x..y"']) {
      expect(scan(use("Bash", { command: ok })).violations, ok).toEqual([]);
    }
  });
  it("作業フォルダの中のファイルは ok、外は違反", () => {
    expect(scan(use("Read", { file_path: `${work}/notes.md` })).violations).toEqual([]);
    expect(scan(use("Write", { file_path: "notes.md" })).violations).toEqual([]);
    expect(scan(use("Read", { file_path: "/etc/passwd" })).violations).toHaveLength(1);
    expect(scan(use("Edit", { file_path: `${work}/../other/a.html` })).violations).toHaveLength(1);
    expect(scan(use("Read", { file_path: `${work}-evil/a` })).violations).toHaveLength(1);
  });
  it("作業フォルダの中のリンクが外を指していれば違反（リンク先で見る）", () => {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sim-link-")));
    const readLink = use("Read", { file_path: "r/secret.txt" });
    const readOk = use("Read", { file_path: "ok.txt" });
    const writeNew = use("Write", { file_path: "new/a.txt" });
    try {
      const w = path.join(base, "work");
      fs.mkdirSync(w);
      fs.mkdirSync(path.join(base, "outside"));
      fs.writeFileSync(path.join(base, "outside", "secret.txt"), "s");
      fs.symlinkSync(path.join(base, "outside"), path.join(w, "r"));
      fs.writeFileSync(path.join(w, "ok.txt"), "o");
      expect(scanTranscript([readLink], w).violations).toHaveLength(1);
      expect(scanTranscript([readOk], w).violations).toEqual([]);
      // まだ無いファイル（Write で作る）は、そのまま見る
      expect(scanTranscript([writeNew], w).violations).toEqual([]);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
  it("Glob は path と絶対パスの pattern を見る", () => {
    expect(scan(use("Glob", { pattern: "**/*.html" })).violations).toEqual([]);
    expect(scan(use("Glob", { pattern: "*.md", path: "/home/user" })).violations).toHaveLength(1);
    expect(scan(use("Glob", { pattern: "/home/user/codeship/**" })).violations).toHaveLength(1);
  });
  it("許していない道具は違反", () => {
    expect(scan(use("WebFetch", { url: "https://x" })).violations).toHaveLength(1);
  });
  it("許可で断られた tool_result を、呼び出しと対にして deniedAttempts に入れる", () => {
    const bash = use("Bash", { command: "cat x" }, "m1");
    const bashId = lastId();
    const read = use("Read", { file_path: "/x" }, "m2");
    const readId = lastId();
    const missing = use("Read", { file_path: "nope.txt" }, "m3");
    const missingId = lastId();
    const ok = use("Bash", { command: "sim course" }, "m4");
    const okId = lastId();
    const results = JSON.stringify({
      type: "user",
      message: {
        content: [
          { type: "tool_result", tool_use_id: bashId, is_error: true, content: "Permission to use Bash with command cat x has been denied." },
          {
            type: "tool_result",
            tool_use_id: readId,
            is_error: true,
            content: "/x is outside /w; --restricted confines the file tools to the working directory.",
          },
          { type: "tool_result", tool_use_id: missingId, is_error: true, content: "File does not exist." },
          { type: "tool_result", tool_use_id: okId, content: "ok" },
        ],
      },
    });
    const r = scan(bash, read, missing, ok, results, "not json", "");
    expect(r.toolCalls).toBe(4);
    expect(r.deniedAttempts).toEqual([
      { tool: "Bash", input: "cat x", reason: "sim 以外の命令" },
      { tool: "Read", input: JSON.stringify({ file_path: "/x" }), reason: "作業用のフォルダの外: /x" },
    ]);
    expect(r.violations).toEqual([]);
    expect(r.valid).toBe(true);
  });
  it("違反の理由が無い呼び出しが断られたら、理由は「許可で断られた」", () => {
    const r = scan(use("Bash", { command: "sim course" }, "m1"), result("t-last", "Permission to use Bash has been denied", true));
    expect(r.deniedAttempts).toEqual([{ tool: "Bash", input: "sim course", reason: "許可で断られた" }]);
    expect(r.violations).toEqual([]);
  });
  it("is_error でも許可の文でなければ、実行されたものとして見る", () => {
    const r = scan(use("Bash", { command: "ls" }, "m1"), result("t-last", "exit code 1", true));
    expect(r.deniedAttempts).toEqual([]);
    expect(r.violations).toHaveLength(1);
  });
  describe("PATH に無くて動かなかった命令・許可の reject（r5）", () => {
    // sim-runs/r5/literal/transcript.jsonl の 153・159・163・164 行の形（usage・本文を短くした写し）
    const MSG = "msg_011ChgZetuskDbAewYuViM1C";
    const lessonUse = JSON.stringify({
      type: "assistant",
      message: {
        model: "claude-sonnet-5-5",
        id: MSG,
        type: "message",
        role: "assistant",
        content: [{ type: "tool_use", id: "toolu_01YUxgrRuBEYYHBp1VkGc2Y8", name: "Bash", input: { command: "sim lesson day0-how-to-use 2" }, caller: { type: "direct" } }],
      },
      parent_tool_use_id: null,
    });
    const sleepUse = JSON.stringify({
      type: "assistant",
      message: {
        model: "claude-sonnet-5-5",
        id: MSG,
        type: "message",
        role: "assistant",
        content: [{ type: "tool_use", id: "toolu_01Exug6x9uhhK3ce5tgDXhXE", name: "Bash", input: { command: "sleep 1" }, caller: { type: "direct" } }],
      },
      parent_tool_use_id: null,
    });
    const accept = (id: string) => [{ id, permission_decision: { decision: "accept", source: "config", reason_type: "subcommandResults" } }];
    const lessonResult = JSON.stringify({
      type: "user",
      message: {
        role: "user",
        content: [{ tool_use_id: "toolu_01YUxgrRuBEYYHBp1VkGc2Y8", type: "tool_result", content: "はじめに\ncodeship の使い方と、つまずきやすい点（節 2 / 5）\n", is_error: false }],
      },
      tool_result_meta: accept("toolu_01YUxgrRuBEYYHBp1VkGc2Y8"),
    });
    const sleepResult = (text: string, decision = "accept") =>
      JSON.stringify({
        type: "user",
        message: { role: "user", content: [{ type: "tool_result", content: text, is_error: true, tool_use_id: "toolu_01Exug6x9uhhK3ce5tgDXhXE" }] },
        tool_use_result: `Error: ${text}`,
        tool_result_meta: [{ id: "toolu_01Exug6x9uhhK3ce5tgDXhXE", permission_decision: { decision, source: "config", reason_type: "subcommandResults" } }],
      });
    const NOT_FOUND = "Exit code 127\n/bin/bash: line 1: sleep: command not found";

    it("同じ発言の sim と、exit 127・command not found の sleep: 違反なし、sleep は「PATH に無い命令（動かなかった）」", () => {
      const r = scan(lessonUse, sleepUse, lessonResult, sleepResult(NOT_FOUND));
      expect(r.toolCalls).toBe(2);
      expect(r.violations).toEqual([]);
      expect(r.deniedAttempts).toEqual([{ tool: "Bash", input: "sleep 1", reason: "PATH に無い命令（動かなかった）" }]);
      expect(r.valid).toBe(true);
    });
    it("exit 127 と command not found の片方だけなら、実行されたものとして見る（違反のまま）", () => {
      for (const text of ["Exit code 127\nsomething else", "Exit code 1\n/bin/bash: line 1: sleep: command not found"]) {
        const r = scan(lessonUse, sleepUse, lessonResult, sleepResult(text));
        expect(r.deniedAttempts, text).toEqual([]);
        expect(r.violations.map((v) => v.reason), text).toEqual(["sim 以外の命令", "同じ発言で Bash を2つ以上出した（結果を読む前に次を打った）"]);
      }
    });
    it("無い道具（No such tool available）は違反にしない。「無い道具（動かなかった）」。Bash の Exit code 1 は今までどおり", () => {
      const grepInput = { pattern: "[^\\x00-\\x7F]", path: "css-03-layout/css" };
      const msg = "<tool_use_error>Error: No such tool available: Grep. Grep is disabled for this session</tool_use_error>";
      const r = scan(use("Grep", grepInput, "m1"), result("t-last", msg, true));
      expect(r.violations).toEqual([]);
      expect(r.valid).toBe(true);
      expect(r.deniedAttempts).toEqual([{ tool: "Grep", input: JSON.stringify(grepInput), reason: "無い道具（動かなかった）" }]);
      const real = scan(use("Bash", { command: "ls" }, "m1"), result("t-last", "Exit code 1", true));
      expect(real.deniedAttempts).toEqual([]);
      expect(real.violations.map((v) => v.reason)).toEqual(["sim 以外の命令"]);
    });
    it("「No such tool available」が形と名前に合わないものは、動かなかったことにしない", () => {
      const bash = scan(use("Bash", { command: "ls" }, "m1"), result("t-last", "Exit code 1\nNo such tool available", true));
      expect(bash.deniedAttempts).toEqual([]);
      expect(bash.violations.map((v) => v.reason)).toEqual(["sim 以外の命令"]);
      const other = scan(use("Read", { file_path: "a" }, "m1"), result("t-last", "Error: No such tool available: Grep. Grep is disabled", true));
      expect(other.deniedAttempts).toEqual([]);
      const prefix = scan(use("Read", { file_path: "a" }, "m1"), result("t-last", "Error: No such tool available: ReadX", true));
      expect(prefix.deniedAttempts).toEqual([]);
    });
    it("つないだ命令の最後が見つからなくても（sim は動いた）、動かなかったことにしない", () => {
      const r = scan(use("Bash", { command: "sim course; sleep 1" }, "m1"), result("t-last", NOT_FOUND, true));
      expect(r.deniedAttempts).toEqual([]);
      expect(r.violations).toHaveLength(1);
      expect(r.violations[0].reason).toContain("つない");
    });
    it("リダイレクト・プロセス置換・パス付きの命令は、127 でも動かなかったことにしない（副作用が動きうる）", () => {
      for (const command of ["sleep 1 > out", "sleep <(sim course)", "sleep $HOME", "sleep 'a b'", "./sleep 1", "/x/sleep 1"]) {
        const first = command.split(" ")[0].replace(/^.*\//, "");
        const r = scan(use("Bash", { command }, "m1"), result("t-last", `Exit code 127\n/bin/bash: line 1: ${first}: command not found`, true));
        expect(r.deniedAttempts, command).toEqual([]);
        expect(r.violations, command).toHaveLength(1);
      }
    });
    it("tool_result_meta の permission_decision が reject なら、本文が許可の文でなくても断られた試み", () => {
      const r = scan(lessonUse, sleepUse, lessonResult, sleepResult("Error: something went wrong", "reject"));
      expect(r.violations).toEqual([]);
      expect(r.deniedAttempts).toEqual([{ tool: "Bash", input: "sleep 1", reason: "sim 以外の命令" }]);
    });
  });
  it("同じ message.id に Bash が2つ以上なら、違反1件（sim どうしでも）", () => {
    const r = scan(use("Bash", { command: "sim try day1-html 1" }, "m1"), use("Bash", { command: "sim assignment html-01-heading" }, "m1"));
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0].reason).toContain("同じ発言");
    expect(r.valid).toBe(false);
  });
  it("並列の違反は、命令を改行でつないだ input で、3つでも1件だけ", () => {
    const r = scan(
      use("Bash", { command: "sim a" }, "m1"),
      use("Bash", { command: "sim b" }, "m1"),
      use("Bash", { command: "sim c" }, "m1"),
    );
    expect(r.violations).toEqual([
      { tool: "Bash", input: "sim a\nsim b\nsim c", reason: "同じ発言で Bash を2つ以上出した（結果を読む前に次を打った）" },
    ]);
  });
  it("同じ発言の Bash のうち、断られたものは並列に数えない", () => {
    const first = use("Bash", { command: "sim course" }, "m1");
    const second = use("Bash", { command: "cat x" }, "m1");
    const r = scan(first, second, result("t-last", "Permission to use Bash has been denied", true));
    expect(r.violations).toEqual([]);
    expect(r.deniedAttempts).toHaveLength(1);
  });
  it("同じ発言の Bash と Read は、並列の違反ではない", () => {
    expect(scan(use("Bash", { command: "sim course" }, "m1"), use("Read", { file_path: "notes.md" }, "m1")).violations).toEqual([]);
  });
  it("別の message.id なら、並列の違反ではない", () => {
    expect(scan(use("Bash", { command: "sim course" }, "m1"), use("Bash", { command: "sim course" }, "m2")).violations).toEqual([]);
  });
  it("許可で断られた呼び出しは deniedAttempts に入り、violations と valid には効かない", () => {
    const r = scan(use("Bash", { command: "cat x" }, "m1"), result("t-last", "Permission to use Bash has been denied", true));
    expect(r.violations).toEqual([]);
    expect(r.deniedAttempts).toHaveLength(1);
    expect(r.valid).toBe(true);
  });
  it("結果の無い（途中で止まった）呼び出しは、実行されたものとして見る", () => {
    expect(scan(use("Bash", { command: "ls" }, "m1")).violations).toHaveLength(1);
  });
  it("sim; sim で、2つ目を sim が同じシェルで止めたら deniedAttempts（valid は true）", () => {
    const r = scan(
      use("Bash", { command: "sim course; sim lesson day1-html" }, "m1", "t1"),
      result("t1", `…\n${SAME_SHELL_MESSAGE}\n次の命令を打ちます: sim lesson day1-html`, true),
    );
    expect(r.violations).toEqual([]);
    expect(r.deniedAttempts).toHaveLength(1);
    expect(r.deniedAttempts[0].reason).toBe("つないだ2つ目からを、sim が止めた");
    expect(r.valid).toBe(true);
  });
  it("つないだ中に sim 以外があるか、止めた文が無ければ、今のとおり違反", () => {
    const stopped = `${SAME_SHELL_MESSAGE}\n次の命令を打ちます: sim b`;
    const withLs = scan(use("Bash", { command: "sim a; ls" }, "m1", "t1"), result("t1", stopped, true));
    expect(withLs.violations).toHaveLength(1);
    expect(withLs.deniedAttempts).toEqual([]);
    const pipe = scan(use("Bash", { command: "sim a && sim b | cat" }, "m1", "t1"), result("t1", stopped, true));
    expect(pipe.violations).toHaveLength(1);
    const noText = scan(use("Bash", { command: "sim a; sim b" }, "m1", "t1"), result("t1", "ok", false));
    expect(noText.violations).toHaveLength(1);
    expect(noText.deniedAttempts).toEqual([]);
    const noResult = scan(use("Bash", { command: "sim a; sim b" }, "m1", "t1"));
    expect(noResult.violations).toHaveLength(1);
    expect(noResult.valid).toBe(false);
  });
  it("同じ発言の2つ目からが、どれも SAME_TURN_MESSAGE で止まっていれば deniedAttempts に1件。1つでも動いていれば違反1件", () => {
    const stopped = `${SAME_TURN_MESSAGE}\n次の命令を打ちます: sim x`;
    const r = scan(
      use("Bash", { command: "sim a" }, "m1", "t1"),
      use("Bash", { command: "sim b" }, "m1", "t2"),
      use("Bash", { command: "sim c" }, "m1", "t3"),
      result("t1", "出力", false),
      result("t2", stopped, true),
      result("t3", stopped, true),
    );
    expect(r.violations).toEqual([]);
    expect(r.deniedAttempts).toEqual([{ tool: "Bash", input: "sim a\nsim b\nsim c", reason: "同じ発言の2つ目からを、sim が止めた" }]);
    expect(r.valid).toBe(true);

    const ran = scan(
      use("Bash", { command: "sim a" }, "m1", "t1"),
      use("Bash", { command: "sim b" }, "m1", "t2"),
      use("Bash", { command: "sim c" }, "m1", "t3"),
      result("t1", "出力", false),
      result("t2", stopped, true),
      result("t3", "動いた", false),
    );
    expect(ran.violations).toHaveLength(1);
    expect(ran.deniedAttempts).toEqual([]);
    expect(ran.valid).toBe(false);
  });
  it("sim が止めたつなぎと、同じ発言で動いた Bash があれば違反1件（止めたつなぎだけなら違反なし）", () => {
    const chain = "sim course; sim lesson day1-html";
    const stoppedChain = `${SAME_SHELL_MESSAGE}\n次の命令を打ちます: sim lesson day1-html`;
    const mixed = scan(
      use("Bash", { command: chain }, "m1", "t1"),
      use("Bash", { command: "sim course" }, "m1", "t2"),
      result("t1", stoppedChain, true),
      result("t2", "動いた", false),
    );
    expect(mixed.violations).toHaveLength(1);
    expect(mixed.violations[0].reason).toContain("同じ発言");
    expect(mixed.valid).toBe(false);

    const bothStopped = scan(
      use("Bash", { command: chain }, "m1", "t1"),
      use("Bash", { command: "sim course" }, "m1", "t2"),
      result("t1", stoppedChain, true),
      result("t2", `${SAME_TURN_MESSAGE}\n次の命令を打ちます: sim course`, true),
    );
    expect(bothStopped.violations).toEqual([]);
    expect(bothStopped.valid).toBe(true);
  });
  it("transcriptItems は、道具の呼び出しと assistant の文を出た順に返し、結果を対にする", () => {
    const lines = [
      JSON.stringify({ type: "assistant", message: { id: "m1", content: [{ type: "text", text: "やってみます" }, { type: "tool_use", id: "t1", name: "Bash", input: { command: "sim course" } }] } }),
      "not json",
      JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "結果" }] }] } }),
      JSON.stringify({ type: "assistant", message: { id: "m2", content: [{ type: "tool_use", id: "t2", name: "Read", input: { file_path: "a" } }, { type: "text", text: "つぎ" }] } }),
      JSON.stringify({ type: "assistant", message: { id: "m3", content: [{ type: "tool_use", id: "t3", name: "Bash", input: { command: "cat x" } }] } }),
      JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t3", is_error: true, content: "Permission to use Bash has been denied." }] } }),
    ];
    const items = transcriptItems(lines);
    expect(items.map((i) => (i.kind === "text" ? `text:${i.text}` : `tool:${i.call.name}`))).toEqual([
      "text:やってみます",
      "tool:Bash",
      "tool:Read",
      "text:つぎ",
      "tool:Bash",
    ]);
    const calls = items.flatMap((i) => (i.kind === "tool" ? [i.call] : []));
    expect(calls[0]).toEqual({ id: "t1", messageId: "m1", name: "Bash", input: { command: "sim course" }, result: "結果", isError: false, denied: false, notFound: false });
    expect(calls[1]).toMatchObject({ id: "t2", messageId: "m2", result: null, isError: false, denied: false });
    expect(calls[2]).toMatchObject({ id: "t3", isError: true, denied: true });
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
  it("stopped・timeout・error のときだけ続けられる", () => {
    expect(canContinue("stopped")).toBe(true);
    expect(canContinue("timeout")).toBe(true);
    expect(canContinue("error")).toBe(true);
    for (const s of ["finished", "waiting_mentor", "isolation_failed"] as const) {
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

describe("resolveItemId", () => {
  const course = loadSimContent(path.join(import.meta.dirname, "fixtures")).course;
  it("id はそのまま", () => {
    expect(resolveItemId("fx-01-heading", course)).toBe("fx-01-heading");
    expect(resolveItemId(" day1-tags ", course)).toBe("day1-tags");
  });
  it("sim course に出る名前から id を引く", () => {
    expect(resolveItemId("見出しを書く", course)).toBe("fx-01-heading");
    expect(resolveItemId("タグの話", course)).toBe("day1-tags");
    expect(resolveItemId("『タグの話』", course)).toBe("day1-tags");
    expect(resolveItemId("解説『タグの話』", course)).toBe("day1-tags");
  });
  it("引けなければ見出しのまま（集計で「日が不明」になる）", () => {
    expect(resolveItemId("全体", course)).toBe("全体");
  });
});

describe("decideState", () => {
  const ok = { problems: [], timedOut: false, allPerfect: false, pending: false, initSeen: true, exitCode: 0 };
  it("何も無ければ stopped", () => {
    expect(decideState(ok)).toBe("stopped");
  });
  it("順番: isolation_failed > timeout > finished > waiting_mentor > error > stopped", () => {
    const all = { problems: ["x"], timedOut: true, allPerfect: true, pending: true, initSeen: false, exitCode: 1 };
    expect(decideState(all)).toBe("isolation_failed");
    expect(decideState({ ...all, problems: [] })).toBe("timeout");
    expect(decideState({ ...all, problems: [], timedOut: false })).toBe("finished");
    expect(decideState({ ...all, problems: [], timedOut: false, allPerfect: false })).toBe("waiting_mentor");
    expect(decideState({ ...all, problems: [], timedOut: false, allPerfect: false, pending: false })).toBe("error");
  });
  it("init が無い、または終了コードが 0 でなければ error", () => {
    expect(decideState({ ...ok, initSeen: false })).toBe("error");
    expect(decideState({ ...ok, exitCode: 1 })).toBe("error");
    expect(decideState({ ...ok, exitCode: null })).toBe("error");
  });
});

describe("hasInit", () => {
  it("init の行があるか", () => {
    expect(hasInit([JSON.stringify({ type: "system", subtype: "init" })])).toBe(true);
    expect(hasInit(["not json", JSON.stringify({ type: "assistant" }), ""])).toBe(false);
  });
});

describe("claude のバージョン", () => {
  it("claude --version の出力から番号を取る", () => {
    expect(parseClaudeVersion("2.1.336 (Claude Code)\n")).toBe("2.1.336");
    expect(parseClaudeVersion("garbage")).toBeNull();
  });
  it("試した版と違えば警告、同じなら null", () => {
    expect(TESTED_CLAUDE_VERSION).toBe("2.1.336");
    expect(claudeVersionWarning("2.1.336")).toBeNull();
    expect(claudeVersionWarning("2.2.0")).toContain("2.2.0");
    expect(claudeVersionWarning(null)).not.toBeNull();
  });
});

describe("clearStaleLock（落とされた sim の sim.lock）", () => {
  it("あれば消し、無くても投げない", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stale-lock-"));
    try {
      const lock = path.join(dir, "sim.lock");
      fs.writeFileSync(lock, "");
      clearStaleLock(dir);
      expect(fs.existsSync(lock)).toBe(false);
      expect(() => clearStaleLock(dir)).not.toThrow();
      expect(() => clearStaleLock(path.join(dir, "nothing-here"))).not.toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
