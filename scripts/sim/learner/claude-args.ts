import fs from "node:fs";
import path from "node:path";

// 学習者（AI）を、切り離した claude -p で動かすための引数・環境・sim の入口。

/** 学習者に見せる道具。これ以外は init で見つけたら止める。 */
export const LEARNER_TOOLS = ["Bash", "Read", "Write", "Edit", "Glob"] as const;

/** 学習者のモデル。start の --model で選ぶ（既定は sonnet） */
export const LEARNER_MODELS = ["sonnet", "haiku"] as const;
export type LearnerModel = (typeof LEARNER_MODELS)[number];

/** session.json のモデル。無い・知らない値（古いファイルなど）は sonnet */
export function sessionModel(s: { model?: string }): LearnerModel {
  return LEARNER_MODELS.find((m) => m === s.model) ?? "sonnet";
}

/**
 * Bash は sim だけ。ファイルの道具は作業用のフォルダ（cwd）の中だけ（--restricted が閉じこめる）。
 * Write・Edit に (./**) を付けない: 付けると、cwd へのリダイレクト（echo a > x、sim course > x）も
 * その許可で通ってしまう（2.1.336 で確認。task-3-report.md）。
 */
const ALLOWED = ["Bash(sim:*)", "Read(./**)", "Write", "Edit", "Glob(./**)"];

/**
 * 読み取りだけの命令は、許可が無くても dontAsk で通る（r1 で ls・grep・echo > が通った）。それを止める
 * 設定は 2.1.336 に無い（--safe-mode では --settings の hooks も効かない）。そこで二重に断る:
 * - PATH を bin（sim だけ）にする（learnerEnv）。外の命令（wc・nl・awk など）は見つからない。
 * - シェルの組み込みの命令と、よく使う命令を名前で断る。ファイルを書くのは Write / Edit だけ。
 */
const DENIED_BASH = [
  "cat", "echo", "printf", "tee", "ls", "cd", "grep", "find", "head", "tail", "sed",
  // PATH が無くても動く、組み込みの命令のうち、dontAsk で通ったもの（task-3-report.md の Fix round 1）
  "pwd", "true", "false", "type", "test", "[", "help", "history", "builtin",
  // ファイルを読みこむ「.」、PATH を使わずに命令を探す command、ファイルがあるかを調べられる [[（計画5 Task 4）
  ".", "command", "[[",
  // 読み取りだけの外の命令。PATH に無いので動かないが、dontAsk で許可は通り、exit 127 の試みが残る（r5 の sleep）
  "sleep", "wait", "date", "which", "whoami", "wc", "sort", "uniq", "diff", "stat", "file", "env", "printenv",
  "id", "uname", "basename", "dirname", "realpath", "readlink",
];
const DISALLOWED = DENIED_BASH.map((c) => `Bash(${c}:*)`);

/**
 * claude -p の引数。最初の指示は stdin で渡す（可変長の --allowedTools・--disallowedTools に飲まれないように）。
 * --restricted: ファイルの道具を cwd に閉じこめ、ユーザーとプロジェクトの設定を読まない。
 * --safe-mode: CLAUDE.md・skills・plugins・hooks・MCP を切る（OAuth はそのまま使える）。
 */
export function buildClaudeArgs(o: {
  sessionId: string;
  resume: boolean;
  systemPrompt: string;
  model: LearnerModel;
}): string[] {
  return [
    "-p",
    "--model",
    o.model,
    "--output-format",
    "stream-json",
    "--verbose",
    "--system-prompt",
    o.systemPrompt,
    "--tools",
    LEARNER_TOOLS.join(","),
    "--allowedTools",
    ALLOWED.join(","),
    "--disallowedTools",
    DISALLOWED.join(","),
    "--permission-mode",
    "dontAsk",
    "--permission-prompts",
    "none",
    "--restricted",
    "--safe-mode",
    "--strict-mcp-config",
    "--disable-slash-commands",
    ...(o.resume ? ["--resume", o.sessionId] : ["--session-id", o.sessionId]),
  ];
}

const SECRET_NAMES = new Set(["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "NPM_TOKEN", "ANTHROPIC_API_KEY"]);
const SECRET_PREFIX = /^(SUPABASE_|VERCEL_|AWS_)/;
const SECRET_SUFFIX = /(_TOKEN|_SECRET|_KEY|PASSWORD)$/i;
/** Claude Code のログインに要る（かもしれない）もの。ANTHROPIC_API_KEY だけは有料なので渡さない。 */
const CLAUDE_AUTH = /^(CLAUDE_|ANTHROPIC_)/;

/** 学習者に渡さない、Claude 以外の鍵・トークンか */
export function isHostSecret(name: string): boolean {
  if (SECRET_NAMES.has(name)) return true;
  if (CLAUDE_AUTH.test(name)) return false;
  return SECRET_PREFIX.test(name) || SECRET_SUFFIX.test(name);
}

/**
 * CLAUDECODE を消し（入れ子の起動が断られるため）、Claude 以外の鍵・トークンを除き、
 * PATH を binDir だけにした写し（学習者の Bash で sim 以外の命令が見つからないように）。
 * HOME・XDG_*・プロキシ・CA の変数は残す。claude 自身は絶対パスで起動する。
 */
export function learnerEnv(base: NodeJS.ProcessEnv, binDir: string): NodeJS.ProcessEnv {
  const env = {} as NodeJS.ProcessEnv;
  for (const [k, v] of Object.entries(base)) if (!isHostSecret(k)) env[k] = v;
  delete env.CLAUDECODE;
  env.PATH = binDir;
  return env;
}

/** PATH の順に探し、実行できる最初の name の絶対パス（無ければ null） */
export function findExecutable(name: string, searchPath: string | undefined): string | null {
  for (const dir of (searchPath ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const file = path.resolve(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // 無いか、実行できない
    }
  }
  return null;
}

/** sh の単一引用符で囲む */
export function shQuote(s: string): string {
  return `'${s.replaceAll("'", `'\\''`)}'`;
}

/**
 * 学習者の bin/sim。npm は INIT_CWD を呼んだ人の cwd（作業用のフォルダ）にするので、
 * resolveLearnerDir がそれを使う。学習者の PATH は bin だけなので、npm は絶対パスで呼び、
 * sim の中では元の PATH（hostPath）に戻す。
 */
export function wrapperScript(o: {
  repo: string;
  stateDir: string;
  workDir: string;
  npm: string;
  hostPath: string;
  persona: string;
}): string {
  return [
    "#!/bin/sh",
    `export PATH=${shQuote(o.hostPath)}`,
    `export SIM_STATE_DIR=${shQuote(o.stateDir)}`,
    `export SIM_WORK_DIR=${shQuote(o.workDir)}`,
    // sim はこれを見て、関所（run・try を先に）と、ペルソナごとの読み方（skimmer は1節まで）を決める
    `export SIM_PERSONA=${shQuote(o.persona)}`,
    // sim を呼んだシェル。同じシェル（1回の Bash）からの2回目の sim を、sim が断るのに使う
    'export SIM_SHELL_PID="$PPID"',
    // 呼ばれた時刻（ms）。前の sim が終わってから短い間なら、同じ発言の並列の2つ目以降の疑い（same-turn.ts）
    'export SIM_CALLED_AT="$(date +%s%3N)"',
    `exec ${shQuote(o.npm)} --prefix ${shQuote(o.repo)} run --silent sim -- "$@"`,
    "",
  ].join("\n");
}
