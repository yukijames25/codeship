import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSimContent } from "../content";
import type { CourseDay } from "../../../src/lib/course";
import { REPO_ROOT } from "../paths";
import { CONTINUE_PROMPT, KICKOFF_PROMPT, PERSONAS, learnerSystemPrompt, resumePrompt, type PersonaId } from "../prompts";
import { appendJsonl, readJsonl, type SubmissionRecord } from "../state";
import { LEARNER_MODELS, buildClaudeArgs, findExecutable, learnerEnv, sessionModel, wrapperScript, type LearnerModel } from "./claude-args";
import { checkInit, hasInit, isInside, realpathLoose, scanTranscript, type Violation } from "./transcript";

// supervisor だけが使う。学習者（AI）には見せない。

export type LearnerState = "finished" | "waiting_mentor" | "stopped" | "timeout" | "isolation_failed" | "error";

/**
 * status.json。toolCalls・violations・deniedAttempts は transcript.jsonl 全体（start・resume・continue の合計）を数えたもの。
 */
export interface LearnerStatus {
  state: LearnerState;
  exitCode: number | null;
  mentorQuestion?: string;
  itemId?: string;
  toolCalls: number;
  /** 実行された違反（並列の Bash を含む）。valid はこれだけで決まる */
  violations: Violation[];
  /** 許可で断られた試み（実行されていない）。違反には数えない */
  deniedAttempts: Violation[];
  /** 実行された違反が1件も無いか。false なら、この学習者の結果で基準1を判定しない */
  valid: boolean;
  /** isolation_failed のときの checkInit の問題 */
  problems?: string[];
}

interface SessionInfo {
  sessionId: string;
  persona: PersonaId;
  workDir: string;
  /** 無い古い session.json は sonnet */
  model?: LearnerModel;
  startedAt: string;
  /** start のときの claude --version（取れなければ null） */
  claudeVersion?: string | null;
  /** 学習者の bin（sim だけ）。無い古い session.json は、resume・continue のときに作り直して足す */
  binDir?: string;
}

/** 逃げ道の試験（10 通りすべて拒否）を通した Claude Code の版 */
export const TESTED_CLAUDE_VERSION = "2.1.336";

export function parseClaudeVersion(out: string): string | null {
  return /(\d+\.\d+\.\d+)/.exec(out)?.[1] ?? null;
}

/** 試した版と違えば警告の文（同じなら null） */
export function claudeVersionWarning(version: string | null): string | null {
  if (version === TESTED_CLAUDE_VERSION) return null;
  return (
    `警告: claude の版が ${version ?? "(不明)"} です。切り離しの試験は ${TESTED_CLAUDE_VERSION} で通しました。` +
    "版が変わったら、逃げ道の試験（task-8-report.md の10通り）をやり直してください。"
  );
}

/** claude の絶対パス（学習者の PATH には無いので、ここで引く） */
function claudeBin(): string {
  return findExecutable("claude", process.env.PATH) ?? "claude";
}

function currentClaudeVersion(): string | null {
  const r = spawnSync(claudeBin(), ["--version"], { encoding: "utf8", env: learnerEnv(process.env, "/nonexistent") });
  return r.status === 0 ? parseClaudeVersion(r.stdout ?? "") : null;
}

interface MentorRecord {
  ts: string;
  itemId?: string;
  question: string;
  hint: string;
}

/** nudges.jsonl の1行。メンターのヒントとは別に数える。 */
export interface NudgeRecord {
  ts: string;
  kind: "continue";
}

export function nudgeRecord(now: Date): NudgeRecord {
  return { ts: now.toISOString(), kind: "continue" };
}

/** グループの誰かがまだ生きているか */
export function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** プロセスグループ全体に送る。もう無ければ何もしない。 */
export function killGroup(pid: number, sig: NodeJS.Signals): void {
  try {
    process.kill(-pid, sig);
  } catch {
    // ESRCH: もう無い
  }
}

/** グループが無くなるまで待つ。ms 以内に無くなれば true。 */
export async function waitGroupGone(pid: number, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (groupAlive(pid)) {
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
  return true;
}

/** continue は、途中で止まったとき（stopped / timeout）と、claude が失敗したとき（error）だけ */
export function canContinue(state: LearnerState): boolean {
  return state === "stopped" || state === "timeout" || state === "error";
}

/** 状態の決め方。上にあるものほど強い。 */
export function decideState(o: {
  problems: string[];
  timedOut: boolean;
  allPerfect: boolean;
  pending: boolean;
  initSeen: boolean;
  exitCode: number | null;
}): LearnerState {
  if (o.problems.length) return "isolation_failed";
  if (o.timedOut) return "timeout";
  if (o.allPerfect) return "finished";
  if (o.pending) return "waiting_mentor";
  if (!o.initSeen || o.exitCode !== 0) return "error";
  return "stopped";
}

/** notes.md の見出しから、解説か課題の id を引く。id か、sim course に出る名前（『』や「解説」付きも可）。引けなければそのまま。 */
export function resolveItemId(heading: string, course: CourseDay[]): string {
  const h = heading.trim();
  const items = course.flatMap((d) => d.items);
  const idOf = (i: (typeof items)[number]) => (i.kind === "lesson" ? i.lesson.id : i.assignment.id);
  const titleOf = (i: (typeof items)[number]) => (i.kind === "lesson" ? i.lesson.title : i.assignment.title);
  if (items.some((i) => idOf(i) === h)) return h;
  const name = h.replace(/^解説\s*/, "").replace(/^『(.*)』$/, "$1").trim();
  const hit = items.find((i) => titleOf(i).trim() === name || titleOf(i).trim() === h);
  return hit ? idOf(hit) : h;
}

const MENTOR_LINE = /^\s*- メンターに聞く[:：]\s*(.*)$/;

/** notes.md の「- メンターに聞く:」が返事より多ければ、最後の質問と、その上の一番近い ## 見出し。 */
export function pendingMentorQuestion(notes: string, mentorCount: number): { question: string; itemId?: string } | null {
  const lines = notes.split("\n");
  const asks = lines.flatMap((l, i) => (MENTOR_LINE.test(l) ? [i] : []));
  if (asks.length <= mentorCount) return null;
  const last = asks[asks.length - 1];
  const question = MENTOR_LINE.exec(lines[last])![1].trim();
  for (let i = last - 1; i >= 0; i--) {
    if (lines[i].startsWith("## ")) return { question, itemId: lines[i].slice(3).trim() };
  }
  return { question };
}

/** 作業用のフォルダがリポジトリと重なるなら、その理由（重ならなければ null）。 */
export function checkWorkDir(workDir: string, repo: string): string | null {
  if (isInside(workDir, repo)) return `作業用のフォルダがリポジトリの中です: ${workDir}`;
  if (isInside(repo, workDir)) return `作業用のフォルダがリポジトリを含んでいます: ${workDir}`;
  return null;
}

/**
 * 学習者の bin（sim だけ）。作業用のフォルダの隣に置き、リポジトリの中には置かない
 * （PATH に出るので、リポジトリの場所を教えないように）。
 */
export function learnerBinDir(workDir: string): string {
  return `${workDir}-bin`;
}

/** binDir に sim の wrapper を書く。失敗の理由（できれば null） */
function installSimWrapper(o: {
  binDir: string;
  repo: string;
  runDir: string;
  workDir: string;
  persona: PersonaId;
}): string | null {
  const overlap = checkWorkDir(o.binDir, o.repo);
  if (overlap) return overlap;
  const npm = findExecutable("npm", process.env.PATH);
  if (!npm) return "npm が PATH にありません";
  fs.mkdirSync(o.binDir, { recursive: true });
  const sim = path.join(o.binDir, "sim");
  fs.writeFileSync(
    sim,
    wrapperScript({
      repo: o.repo,
      stateDir: o.runDir,
      workDir: o.workDir,
      npm,
      hostPath: process.env.PATH ?? "",
      persona: o.persona,
    }),
  );
  fs.chmodSync(sim, 0o755);
  return null;
}

function allAssignmentsPerfect(stateDir: string): boolean {
  const records = readJsonl<SubmissionRecord>(path.join(stateDir, "submissions.jsonl"));
  const perfect = new Set(records.filter((r) => r.result.score === r.result.maxScore).map((r) => r.assignmentId));
  const ids = loadSimContent(REPO_ROOT).course.flatMap((d) =>
    d.items.flatMap((i) => (i.kind === "assignment" ? [i.assignment.id] : [])),
  );
  return ids.length > 0 && ids.every((id) => perfect.has(id));
}

interface Launch {
  runDir: string;
  session: SessionInfo;
  resume: boolean;
  prompt: string;
  timeoutMin: number;
}

/** 落とされた sim が残した sim.lock を消す。claude を起こす前は、生きている学習者の sim は無い */
export function clearStaleLock(runDir: string): void {
  try {
    fs.rmSync(path.join(runDir, "sim.lock"), { force: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}

async function launch(o: Launch): Promise<LearnerStatus> {
  const { runDir, session } = o;
  clearStaleLock(runDir);
  const model = sessionModel(session);
  const transcriptFile = path.join(runDir, "transcript.jsonl");
  const stderrFile = path.join(runDir, "stderr.log");
  const args = buildClaudeArgs({
    sessionId: session.sessionId,
    resume: o.resume,
    systemPrompt: learnerSystemPrompt(session.persona),
    model,
  });
  // detached: claude を新しいプロセスグループの頭にし、sim → npm → node → Chromium までまとめて止める
  const child = spawn(claudeBin(), args, {
    cwd: session.workDir,
    env: learnerEnv(process.env, session.binDir ?? learnerBinDir(session.workDir)),
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
  });
  const pid = child.pid;
  const stop = (sig: NodeJS.Signals) => {
    if (pid !== undefined) killGroup(pid, sig);
  };

  let initSeen = false;
  let problems: string[] = [];
  let timedOut = false;
  let buf = "";

  const onLine = (line: string) => {
    fs.appendFileSync(transcriptFile, `${line}\n`);
    if (initSeen) return;
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    const e = event as { type?: unknown; subtype?: unknown };
    if (e.type !== "system" || e.subtype !== "init") return;
    initSeen = true;
    problems = checkInit(event, REPO_ROOT, model);
    if (problems.length) stop("SIGKILL");
  };

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buf += chunk;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      onLine(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
    }
  });
  child.stderr.on("data", (chunk: Buffer) => fs.appendFileSync(stderrFile, chunk));

  let killTimer: NodeJS.Timeout | undefined;
  const timer = setTimeout(
    () => {
      timedOut = true;
      stop("SIGTERM");
      killTimer = setTimeout(() => stop("SIGKILL"), 10_000);
    },
    o.timeoutMin * 60_000,
  );

  // 別グループなので端末の Ctrl-C は届かない。こちらで受けて、グループに送る
  const forward = () => stop("SIGTERM");
  process.on("SIGINT", forward);
  process.on("SIGTERM", forward);

  child.stdin.on("error", () => {}); // すぐ殺したときの EPIPE
  child.stdin.end(o.prompt);

  const closed = new Promise<void>((resolve) => {
    child.on("close", () => resolve());
    child.on("error", () => resolve());
  });
  const exitCode = await new Promise<number | null>((resolve) => {
    child.on("error", (err) => {
      fs.appendFileSync(stderrFile, `spawn error: ${err.message}\n`);
      resolve(null);
    });
    child.on("exit", (code) => resolve(code));
  });

  // status.json は、グループが全部いなくなってから書く
  if (pid !== undefined && !(await waitGroupGone(pid, 10_000))) {
    fs.appendFileSync(stderrFile, "runner: claude の終了後も残ったプロセスを SIGKILL しました\n");
    stop("SIGKILL");
    await waitGroupGone(pid, 5_000);
  }
  await closed;
  clearTimeout(timer);
  clearTimeout(killTimer);
  process.off("SIGINT", forward);
  process.off("SIGTERM", forward);
  if (buf !== "") onLine(buf);

  const lines = fs.existsSync(transcriptFile) ? fs.readFileSync(transcriptFile, "utf8").split("\n") : [];
  const scan = scanTranscript(lines, session.workDir);
  const base = { exitCode, ...scan };

  const notesFile = path.join(session.workDir, "notes.md");
  const notes = fs.existsSync(notesFile) ? fs.readFileSync(notesFile, "utf8") : "";
  const mentorCount = readJsonl<MentorRecord>(path.join(runDir, "mentor.jsonl")).length;
  const pending = pendingMentorQuestion(notes, mentorCount);
  const course = loadSimContent(REPO_ROOT).course;
  const state = decideState({
    problems,
    timedOut,
    allPerfect: allAssignmentsPerfect(runDir),
    pending: pending !== null,
    initSeen,
    exitCode,
  });
  if (state === "isolation_failed") return { state, ...base, problems };
  if (state === "waiting_mentor" && pending) {
    const itemId = pending.itemId === undefined ? undefined : resolveItemId(pending.itemId, course);
    return { state, ...base, mentorQuestion: pending.question, itemId };
  }
  return { state, ...base };
}

/** 作業用のフォルダの写しを取り直す。失敗しても止めない（status.json はもう書いてある）。 */
function refreshWorkCopy(runDir: string, workDir: string): void {
  const workCopy = path.join(runDir, "work");
  try {
    fs.rmSync(workCopy, { recursive: true, force: true });
    fs.cpSync(workDir, workCopy, { recursive: true });
  } catch (e) {
    const msg = `runner: work/ の写しに失敗しました: ${e instanceof Error ? e.message : String(e)}\n`;
    fs.appendFileSync(path.join(runDir, "stderr.log"), msg);
    process.stderr.write(msg);
  }
}

export interface Options {
  command: "start" | "resume" | "continue";
  run: string;
  persona: PersonaId;
  workRoot: string;
  timeoutMin: number;
  hint?: string;
  model: LearnerModel;
}

const USAGE = [
  "使い方:",
  "  npm run sim:learner -- start --run <runId> --persona <id> [--work-root <dir>] [--model sonnet|haiku] [--timeout-min 120]",
  "  npm run sim:learner -- resume --run <runId> --persona <id> --hint <text> [--timeout-min 120]",
  "  npm run sim:learner -- continue --run <runId> --persona <id> [--timeout-min 120]",
].join("\n");

export function parseArgs(argv: string[]): Options | string {
  const [command, ...rest] = argv;
  if (command !== "start" && command !== "resume" && command !== "continue") return USAGE;
  const flags = new Map<string, string>();
  for (let i = 0; i < rest.length; i += 2) {
    const k = rest[i];
    const v = rest[i + 1];
    if (!k.startsWith("--") || v === undefined) return USAGE;
    flags.set(k.slice(2), v);
  }
  const run = flags.get("run");
  const persona = flags.get("persona");
  if (!run || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(run)) return `--run が正しくありません\n${USAGE}`;
  if (!persona || !PERSONAS.includes(persona as PersonaId)) {
    return `--persona は ${PERSONAS.join(" / ")} のどれかです\n${USAGE}`;
  }
  const timeoutMin = Number(flags.get("timeout-min") ?? "120");
  if (!(timeoutMin > 0)) return `--timeout-min が正しくありません\n${USAGE}`;
  const modelFlag = flags.get("model");
  if (modelFlag !== undefined && command !== "start") return `--model は start だけです\n${USAGE}`;
  const model = modelFlag ?? "sonnet";
  if (!LEARNER_MODELS.includes(model as LearnerModel)) {
    return `--model は ${LEARNER_MODELS.join(" / ")} のどれかです\n${USAGE}`;
  }
  const hint = flags.get("hint");
  if (command === "resume" && !hint) return `resume には --hint が要ります\n${USAGE}`;
  return {
    command,
    run,
    persona: persona as PersonaId,
    workRoot: flags.get("work-root") ?? path.join(os.tmpdir(), "codeship-sim"),
    timeoutMin,
    hint,
    model: model as LearnerModel,
  };
}

function writeJson(file: string, data: unknown): void {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

export async function main(argv: string[]): Promise<number> {
  const opts = parseArgs(argv);
  if (typeof opts === "string") {
    process.stderr.write(`${opts}\n`);
    return 2;
  }
  const repo = fs.realpathSync(REPO_ROOT);
  const runDir = path.join(repo, "sim-runs", opts.run, opts.persona);
  const sessionFile = path.join(runDir, "session.json");
  const statusFile = path.join(runDir, "status.json");
  const fail = (msg: string) => {
    process.stderr.write(`${msg}\n`);
    return 1;
  };

  let session: SessionInfo;
  let prompt: string;
  let resume = opts.command !== "start";
  if (opts.command === "start") {
    const workDir = realpathLoose(path.join(opts.workRoot, opts.run, opts.persona));
    const overlap = checkWorkDir(workDir, repo);
    if (overlap) return fail(overlap);
    if (fs.existsSync(sessionFile)) return fail(`もう始まっています: ${sessionFile}`);
    if (fs.existsSync(workDir) && fs.readdirSync(workDir).length > 0) {
      return fail(`作業用のフォルダが空ではありません: ${workDir}`);
    }
    const binDir = learnerBinDir(workDir);
    fs.mkdirSync(workDir, { recursive: true });
    fs.mkdirSync(runDir, { recursive: true });
    const installError = installSimWrapper({ binDir, repo, runDir, workDir, persona: opts.persona });
    if (installError) return fail(installError);
    session = {
      sessionId: randomUUID(),
      persona: opts.persona,
      workDir,
      model: opts.model,
      startedAt: new Date().toISOString(),
      claudeVersion: currentClaudeVersion(),
      binDir,
    };
    writeJson(sessionFile, session);
    prompt = KICKOFF_PROMPT;
  } else {
    if (!fs.existsSync(sessionFile)) return fail(`まだ始まっていません: ${runDir}`);
    session = JSON.parse(fs.readFileSync(sessionFile, "utf8")) as SessionInfo;
    // status.json が無い = 前の起動が status を書く前に落ちた。error と同じに扱う
    const status: Pick<LearnerStatus, "state" | "itemId" | "mentorQuestion"> = fs.existsSync(statusFile)
      ? (JSON.parse(fs.readFileSync(statusFile, "utf8")) as LearnerStatus)
      : { state: "error" };
    if (opts.command === "resume" && status.state !== "waiting_mentor") {
      return fail(`メンターを待っていません（${status.state}）`);
    }
    if (opts.command === "continue" && !canContinue(status.state)) {
      return fail(`続けられるのは stopped・timeout・error のときだけです（${status.state}）`);
    }
    const overlap = checkWorkDir(realpathLoose(session.workDir), repo);
    if (overlap) return fail(overlap);
    // wrapper は毎回書き直す（古い wrapper には SIM_PERSONA が無い）。
    // 計画5より前の session.json には binDir が無い: bin がリポジトリの中で、PATH が bin だけだと npm が見つからない。隣に作り直す
    const binDir = session.binDir ?? learnerBinDir(session.workDir);
    const installError = installSimWrapper({ binDir, repo, runDir, workDir: session.workDir, persona: session.persona });
    if (installError) return fail(installError);
    if (!session.binDir) {
      session = { ...session, binDir };
      writeJson(sessionFile, session);
    }
    if (opts.command === "resume") {
      const record: MentorRecord = {
        ts: new Date().toISOString(),
        itemId: status.itemId,
        question: status.mentorQuestion ?? "",
        hint: opts.hint!,
      };
      appendJsonl(path.join(runDir, "mentor.jsonl"), record);
      prompt = resumePrompt(opts.hint!);
    } else {
      appendJsonl(path.join(runDir, "nudges.jsonl"), nudgeRecord(new Date()));
      // claude が init の前に落ちていれば、会話がまだ無いので、同じ id で最初からやり直す
      const transcript = path.join(runDir, "transcript.jsonl");
      const started = fs.existsSync(transcript) && hasInit(fs.readFileSync(transcript, "utf8").split("\n"));
      resume = started;
      prompt = started ? CONTINUE_PROMPT : KICKOFF_PROMPT;
    }
  }

  const versionWarning = claudeVersionWarning(currentClaudeVersion());
  if (versionWarning) process.stderr.write(`${versionWarning}\n`);

  const status = await launch({
    runDir,
    session,
    resume,
    prompt,
    timeoutMin: opts.timeoutMin,
  });
  writeJson(statusFile, status);
  refreshWorkCopy(runDir, session.workDir);
  process.stdout.write(
    `${status.state}（道具 ${status.toolCalls} 回・違反 ${status.violations.length}・断られた試み ${status.deniedAttempts.length}・モデル ${sessionModel(session)}）\n`,
  );
  if (status.mentorQuestion) process.stdout.write(`メンターに聞く（${status.itemId ?? "?"}）: ${status.mentorQuestion}\n`);
  if (status.problems) process.stdout.write(`${status.problems.join("\n")}\n`);
  return status.state === "isolation_failed" || status.state === "error" ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
