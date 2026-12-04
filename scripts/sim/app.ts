import fs from "node:fs";
import path from "node:path";
import { DAILY_SUBMISSION_LIMIT } from "../../src/config/limits";
import type { Assignment } from "../../src/lib/content/schema";
import { todayInTokyo } from "../../src/lib/dates";
import { gradeSubmission } from "../../src/lib/grading/grade";
import { BAD_REQUEST_MESSAGE, LIMIT_MESSAGE, NOT_FOUND_MESSAGE } from "../../src/lib/submissions/messages";
import { submissionRequestSchema } from "../../src/lib/submissions/request";
import type { TryFiles } from "../../src/lib/content/try-block";
import type { RunResult } from "../../src/lib/runner/srcdoc";
import { readLearnerFiles, withSimBrowser } from "./browser";
import { formatAssignment, formatResult } from "./assignment-text";
import { loadSimContent, type SimContent } from "./content";
import { formatCourse } from "./course-text";
import { extractTryExamples, formatLesson } from "./lesson-text";
import { REPO_ROOT, resolveLearnerDir } from "./paths";
import { formatRunOutput, formatTryOutput } from "./run-text";
import { buildSyllabus, checkOffSyllabus } from "./syllabus";
import { appendJsonl, markRead, readJsonl, readState, type SubmissionRecord } from "./state";

export type SimRun = (files: TryFiles, assignment: Assignment | null) => Promise<RunResult>;

export interface SimDeps {
  content: SimContent;
  /** sim-runs/<runId>/<persona>/ */
  stateDir: string;
  /** sim を呼んだ場所。学習者が渡すフォルダはここから解決する */
  callerCwd: string;
  /** 学習者が使ってよいフォルダ。null なら制限しない（手で使うときだけ） */
  workDir: string | null;
  now: () => Date;
  withRunner: <T>(fn: (run: SimRun) => Promise<T>) => Promise<T>;
}

/** 学習者に見せるエラー。exit 1 になり、message をそのまま出す */
export class SimUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimUserError";
  }
}

export const HELP_TEXT = `codeship の練習用の道具です。画面のかわりに、次の命令を使います。
  sim course                          学ぶ順の一覧（「課題」の画面）
  sim lesson <解説の名前>               解説を読む（読むと ✓ が付きます）
  sim try <解説の名前> <番号> [フォルダ]  解説の「動かしてみる」を動かす
  sim assignment <課題の名前>           課題の画面を開く（書く場所のフォルダができます）
  sim run <課題の名前> <フォルダ>        「実行」ボタン
  sim submit <課題の名前> <フォルダ>     「提出」ボタン
タブと考察の欄は、フォルダの中のファイルです:
  HTML タブ = html　CSS タブ = css　JS タブ = js　考察 = reflection.txt
`;

export type SimCommand = (args: string[], deps: SimDeps) => Promise<string>;

export function submissionsFile(stateDir: string): string {
  return path.join(stateDir, "submissions.jsonl");
}

/** 学習者が渡したフォルダを解決する。作業用のフォルダの外なら学習者向けのエラー */
function learnerDir(arg: string, deps: SimDeps): string {
  const r = resolveLearnerDir(arg, deps);
  if (!r.ok) throw new SimUserError(r.message);
  return r.dir;
}

/** 番号は半角の数字だけ（全角の数字は読まない） */
function exampleIndex(raw: string | undefined, count: number): number {
  const n = raw !== undefined && /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
  if (!(n >= 1 && n <= count)) throw new SimUserError(`この解説の「動かしてみる」は 1〜${count} 番です`);
  return n;
}

const tryCommand: SimCommand = async (args, deps) => {
  const [id, rawN, dirArg] = args;
  if (!id) throw new SimUserError("解説の名前と番号を付けてください。例: sim try <解説の名前> <番号>（一覧は sim course）");
  const lesson = deps.content.lessons.find((l) => l.id === id);
  if (!lesson) throw new SimUserError(`解説「${id}」は見つかりません。sim course で名前を確かめてください。`);
  const examples = extractTryExamples(lesson.body);
  if (examples.length === 0) throw new SimUserError(`解説「${id}」に「動かしてみる」はありません`);
  const n = exampleIndex(rawN, examples.length);
  const example = examples[n - 1];

  let notice = "";
  let files: TryFiles = example;
  if (dirArg !== undefined) {
    const dir = learnerDir(dirArg, deps);
    if (!fs.existsSync(dir)) {
      // 画面の「元に戻す」のかわり: フォルダを消して、もう一度この命令を使う
      fs.mkdirSync(dir, { recursive: true });
      for (const key of ["html", "css", "js"] as const) fs.writeFileSync(path.join(dir, key), example[key]);
      notice = `フォルダ『${dirArg}』に例をコピーしました。書きかえてから、もう一度同じ命令で動かせます。\n`;
    }
    const { html, css, js } = readLearnerFiles(dir, dirArg);
    files = { html, css, js };
  }
  const result = await deps.withRunner((run) => run(files, null));
  return notice + formatTryOutput(n, files, result);
};

const runAssignment: SimCommand = async (args, deps) => {
  const [id, dirArg] = args;
  if (!id || dirArg === undefined) {
    throw new SimUserError("課題の名前とフォルダを付けてください。例: sim run <課題の名前> <フォルダ>");
  }
  const assignment = deps.content.assignments.find((a) => a.id === id);
  if (!assignment) throw new SimUserError(`課題「${id}」は見つかりません`);
  const { html, css, js } = readLearnerFiles(learnerDir(dirArg, deps), dirArg);
  return formatRunOutput(await deps.withRunner((run) => run({ html, css, js }, assignment)));
};

const assignmentCommand: SimCommand = async (args, deps) => {
  const [id] = args;
  if (!id) throw new SimUserError("課題の名前を付けてください。例: sim assignment <課題の名前>（一覧は sim course）");
  const assignment = deps.content.assignments.find((a) => a.id === id);
  if (!assignment) throw new SimUserError(`課題「${id}」は見つかりません。sim course で名前を確かめてください。`);
  const dir = learnerDir(id, deps);
  let notice: string;
  if (fs.existsSync(dir)) {
    notice = `フォルダ ${id} には、前に書いた内容が残っています\n`;
  } else {
    // 画面では最初のコードが入った状態で開く。下書きがあればそれが残る、のと同じ
    fs.mkdirSync(dir, { recursive: true });
    for (const key of ["html", "css", "js"] as const) fs.writeFileSync(path.join(dir, key), assignment.starter[key]);
    fs.writeFileSync(path.join(dir, "reflection.txt"), "");
    notice = `フォルダ ${id} を用意しました（最初のコードが入っています）\n`;
  }
  return formatAssignment(assignment, deps.content) + "\n" + notice;
};

const submitCommand: SimCommand = async (args, deps) => {
  const [id, dirArg] = args;
  if (!id || dirArg === undefined) {
    throw new SimUserError("課題の名前とフォルダを付けてください。例: sim submit <課題の名前> <フォルダ>");
  }
  // handleSubmission と同じ順: 形 → 課題 → 回数 → 採点 → 保存
  const assignment = deps.content.assignments.find((a) => a.id === id);
  if (!assignment) throw new SimUserError(NOT_FOUND_MESSAGE);
  const files = readLearnerFiles(learnerDir(dirArg, deps), dirArg);
  const run = await deps.withRunner((r) => r({ html: files.html, css: files.css, js: files.js }, assignment));
  const parsed = submissionRequestSchema.safeParse({ assignmentId: id, ...files, run });
  if (!parsed.success) throw new SimUserError(`${BAD_REQUEST_MESSAGE}\n書いた内容はフォルダに残っています`);
  const req = parsed.data;

  const file = submissionsFile(deps.stateDir);
  const past = readJsonl<SubmissionRecord>(file);
  const today = todayInTokyo(deps.now());
  if (past.filter((s) => todayInTokyo(new Date(s.ts)) === today).length >= DAILY_SUBMISSION_LIMIT) {
    throw new SimUserError(LIMIT_MESSAGE);
  }

  const result = gradeSubmission(assignment, req);
  const [runId, persona] = deps.stateDir.split(path.sep).filter((s) => s !== "").slice(-2);
  appendJsonl(file, {
    ts: deps.now().toISOString(),
    runId,
    persona,
    assignmentId: id,
    attempt: past.filter((s) => s.assignmentId === id).length + 1,
    contentVersion: assignment.contentVersion,
    html: req.html,
    css: req.css,
    js: req.js,
    reflection: req.reflection,
    run: req.run,
    result,
    // 画面には出さない。supervisor が読む
    offSyllabus: checkOffSyllabus(buildSyllabus(deps.content), id, req),
  } satisfies SubmissionRecord);
  return formatResult(result);
};

/** 命令の表。あとの命令はここに足す */
export const COMMANDS: Record<string, SimCommand> = {
  help: async () => HELP_TEXT,
  course: async (_args, deps) =>
    formatCourse(
      deps.content,
      readState(deps.stateDir).readLessons,
      readJsonl<SubmissionRecord>(submissionsFile(deps.stateDir)),
    ),
  lesson: async (args, deps) => {
    const id = args[0];
    if (!id) throw new SimUserError("解説の名前を付けてください。例: sim lesson <解説の名前>（一覧は sim course）");
    const lesson = deps.content.lessons.find((l) => l.id === id);
    if (!lesson) throw new SimUserError(`解説「${id}」は見つかりません。sim course で名前を確かめてください。`);
    // 画面では「読んだ ✓」か「次へ」で読んだことになる。sim にボタンはないので、見せたら読んだことにする
    markRead(deps.stateDir, lesson.id);
    return formatLesson(lesson, deps.content);
  },
  try: tryCommand,
  assignment: assignmentCommand,
  run: runAssignment,
  submit: submitCommand,
};

async function dispatch(argv: string[], deps: SimDeps): Promise<{ exitCode: number; output: string }> {
  if (argv.length === 0) return { exitCode: 0, output: HELP_TEXT };
  const [name, ...args] = argv;
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) return { exitCode: 1, output: HELP_TEXT };
  try {
    return { exitCode: 0, output: await command(args, deps) };
  } catch (e) {
    if (e instanceof SimUserError) return { exitCode: 1, output: e.message.endsWith("\n") ? e.message : `${e.message}\n` };
    const output = e instanceof Error ? `${e.stack ?? e.message}\n` : `${String(e)}\n`;
    return { exitCode: 2, output };
  }
}

/** 命令を1つ実行し、結果を commands.jsonl に追記する。0 = ok, 1 = 学習者向けのエラー, 2 = 中のエラー */
export async function runCommand(argv: string[], deps: SimDeps): Promise<{ exitCode: number; output: string }> {
  const result = await dispatch(argv, deps);
  appendJsonl(path.join(deps.stateDir, "commands.jsonl"), {
    ts: deps.now().toISOString(),
    argv,
    exitCode: result.exitCode,
    output: result.output,
  });
  return result;
}

export function depsFromEnv(env: NodeJS.ProcessEnv): SimDeps {
  return {
    content: loadSimContent(REPO_ROOT),
    stateDir: env.SIM_STATE_DIR || path.join(REPO_ROOT, "sim-runs/manual/manual"),
    callerCwd: env.INIT_CWD || process.cwd(),
    workDir: env.SIM_WORK_DIR || null,
    now: () => new Date(),
    withRunner: withSimBrowser,
  };
}
