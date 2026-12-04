import { createHash } from "node:crypto";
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
import { IME_PERSONA, MISTAKE_FILES, injectImeMistakes, mistakeSeed, type InjectedMistake } from "./inject";
import { extractTryExamples, formatLesson, formatLessonSection, formatLessonToc, lessonView } from "./lesson-text";
import { REPO_ROOT, resolveLearnerDir } from "./paths";
import { formatRunOutput, formatTryOutput } from "./run-text";
import { buildSyllabus, checkOffSyllabus } from "./syllabus";
import {
  addOnce,
  appendJsonl,
  markRead,
  readJsonl,
  readState,
  updateState,
  type CommandRecord,
  type RefusalKind,
  type SubmissionRecord,
} from "./state";

export type SimRun = (files: TryFiles, assignment: Assignment | null) => Promise<RunResult>;

export interface SimDeps {
  content: SimContent;
  /** sim-runs/<runId>/<persona>/ */
  stateDir: string;
  /** sim を呼んだ場所。学習者が渡すフォルダはここから解決する */
  callerCwd: string;
  /** 学習者が使ってよいフォルダ。null なら制限しない（手で使うときだけ） */
  workDir: string | null;
  /**
   * 学習者のペルソナ（wrapper の SIM_PERSONA）。あれば学習者として扱い、関所（run・try を先に）を効かせる。
   * 無ければ（監督・メンター・手で使うとき）関所は無く、sim lesson <id> all で全文を読める。
   */
  persona?: string | null;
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
  sim lesson <解説の名前>               解説の目次を見る（見ると ✓ が付きます）
  sim lesson <解説の名前> <節の番号>      解説の、その節を読む
  sim try <解説の名前> <番号> [フォルダ]  解説の「動かしてみる」を動かす
  sim assignment <課題の名前>           課題の画面を開く（書く場所のフォルダができます）
  sim run <課題の名前> <フォルダ>        「実行」ボタン
  sim submit <課題の名前> <フォルダ>     「提出」ボタン
順番の決まり:
  課題を開く前に、その日の解説の「動かしてみる」を1つ以上動かします（sim try）。
  提出の前に、同じ中身で「実行」をします（sim run）。書きかえたら、もう一度 sim run をします。
タブと考察の欄は、フォルダの中のファイルです:
  HTML タブ = html　CSS タブ = css　JS タブ = js　考察 = reflection.txt
フォルダは、いまいる場所からの名前で書きます（/ から始めず、.. も使いません）。
`;

/** 関所で断ったとき。学習者向けのエラーと同じく exit 1 */
export class SimRefusal extends SimUserError {
  constructor(
    readonly kind: RefusalKind,
    message: string,
  ) {
    super(message);
    this.name = "SimRefusal";
  }
}

/** 流し読みのペルソナ。本文は1つの解説につき1節まで */
const SKIMMER = "skimmer";

const isLearner = (deps: SimDeps) => !!deps.persona;

/** run と submit で「同じ中身」かを見る。考察（reflection.txt）は入れない */
function contentHash(files: { html: string; css: string; js: string }): string {
  return createHash("sha256").update(JSON.stringify([files.html, files.css, files.js])).digest("hex");
}

/** 命令が commands.jsonl に足して残すもの。命令が断られても残す */
export interface CommandLog {
  injected?: InjectedMistake[];
}

export type SimCommand = (args: string[], deps: SimDeps, log: CommandLog) => Promise<string>;

export function submissionsFile(stateDir: string): string {
  return path.join(stateDir, "submissions.jsonl");
}

/** 学習者が渡したフォルダを解決する。作業用のフォルダの外なら学習者向けのエラー */
function learnerDir(arg: string, deps: SimDeps): string {
  const r = resolveLearnerDir(arg, deps);
  if (!r.ok) throw new SimUserError(r.message);
  return r.dir;
}

/** ime が同じ課題でまちがいを入れられる提出の回数。3回目からは入れない（直し方を学べたとみなす） */
const IME_MISTAKE_ATTEMPTS = 2;

/**
 * ime のペルソナだけ、学習者のファイルに日本語入力のままのまちがいを入れて書き戻す（inject.ts）。
 * sim run でだけ、中身のハッシュを取る前にかける。submit ではかけない: submit は、前の run と同じ中身で
 * なければ断られ、その中身にはもう run で入れてあるから。こうすると、採点のあとに考察だけを書きかえた
 * 出し直しも、関所で断られない。課題の最初のコード（starter）と同じ行には入れない（学習者が打っていない）。
 * 種は提出の回数で決まる。ime 以外では、何も読まず何も書かない。
 */
function injectForPersona(
  assignment: Assignment,
  dir: string,
  files: { html: string; css: string; js: string; reflection: string },
  deps: SimDeps,
  log: CommandLog,
): { html: string; css: string; js: string; reflection: string } {
  if (deps.persona !== IME_PERSONA) return files;
  const id = assignment.id;
  const attempt = readJsonl<SubmissionRecord>(submissionsFile(deps.stateDir)).filter((s) => s.assignmentId === id).length + 1;
  if (attempt > IME_MISTAKE_ATTEMPTS) return files;
  const memory = readState(deps.stateDir).imeMistakes[id] ?? { injected: [], fixed: [] };
  const starter = { html: assignment.starter.html, css: assignment.starter.css, js: assignment.starter.js };
  const r = injectImeMistakes(files, mistakeSeed(deps.persona, id, attempt), memory, starter);
  if (r.injected.length === 0 && r.fixed.length === 0) return files;
  for (const key of MISTAKE_FILES) if (r.files[key] !== files[key]) fs.writeFileSync(path.join(dir, key), r.files[key]);
  updateState(deps.stateDir, (s) => {
    const m = (s.imeMistakes[id] ??= { injected: [], fixed: [] });
    for (const k of r.fixed) addOnce(m.fixed, k);
    for (const x of r.injected) addOnce(m.injected, x.key);
  });
  if (r.injected.length > 0) log.injected = r.injected;
  return { ...files, ...r.files };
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
  updateState(deps.stateDir, (s) => addOnce(s.triedLessons, lesson.id));
  return notice + formatTryOutput(n, files, result);
};

const runAssignment: SimCommand = async (args, deps, log) => {
  const [id, dirArg] = args;
  if (!id || dirArg === undefined) {
    throw new SimUserError("課題の名前とフォルダを付けてください。例: sim run <課題の名前> <フォルダ>");
  }
  const assignment = deps.content.assignments.find((a) => a.id === id);
  if (!assignment) throw new SimUserError(`課題「${id}」は見つかりません`);
  const dir = learnerDir(dirArg, deps);
  const { html, css, js } = injectForPersona(assignment, dir, readLearnerFiles(dir, dirArg), deps, log);
  const result = await deps.withRunner((run) => run({ html, css, js }, assignment));
  updateState(deps.stateDir, (s) => addOnce((s.runHashes[id] ??= []), contentHash({ html, css, js })));
  return formatRunOutput(result);
};

const assignmentCommand: SimCommand = async (args, deps) => {
  const [id] = args;
  if (!id) throw new SimUserError("課題の名前を付けてください。例: sim assignment <課題の名前>（一覧は sim course）");
  const assignment = deps.content.assignments.find((a) => a.id === id);
  if (!assignment) throw new SimUserError(`課題「${id}」は見つかりません。sim course で名前を確かめてください。`);
  if (isLearner(deps)) checkTriedBefore(assignment, deps);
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

/** その課題の日の解説に「動かしてみる」があるのに、どれも try していなければ断る */
function checkTriedBefore(assignment: Assignment, deps: SimDeps): void {
  const day = deps.content.course.find((d) => d.day === assignment.day);
  const lessons = (day?.items ?? []).flatMap((i) => (i.kind === "lesson" ? [i.lesson] : []));
  const withTries = lessons.filter((l) => extractTryExamples(l.body).length > 0);
  if (withTries.length === 0) return;
  const tried = readState(deps.stateDir).triedLessons;
  if (withTries.some((l) => tried.includes(l.id))) return;
  const first = withTries[0];
  throw new SimRefusal(
    "assignment-before-try",
    [
      `課題を開く前に、解説『${first.title}』の「動かしてみる」を動かしましょう。`,
      `次の命令を打ちます: sim try ${first.id} 1`,
    ].join("\n"),
  );
}

const submitCommand: SimCommand = async (args, deps) => {
  const [id, dirArg] = args;
  if (!id || dirArg === undefined) {
    throw new SimUserError("課題の名前とフォルダを付けてください。例: sim submit <課題の名前> <フォルダ>");
  }
  // handleSubmission と同じ順: 形 → 課題 → 回数 → 採点 → 保存
  const assignment = deps.content.assignments.find((a) => a.id === id);
  if (!assignment) throw new SimUserError(NOT_FOUND_MESSAGE);
  const dir = learnerDir(dirArg, deps);
  // ime のまちがいは入れない（run で入れた中身と同じでなければ、下の関所で断る）
  const files = readLearnerFiles(dir, dirArg);
  if (isLearner(deps) && !(readState(deps.stateDir).runHashes[id] ?? []).includes(contentHash(files))) {
    throw new SimRefusal(
      "submit-before-run",
      [
        `提出の前に、sim run ${id} ${dirArg} で実行結果を確かめましょう。`,
        "（書きかえたあとは、もう一度 sim run をしてから提出します）",
        `次の命令を打ちます: sim run ${id} ${dirArg}`,
      ].join("\n"),
    );
  }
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

const lessonCommand: SimCommand = async (args, deps) => {
  const [id, part] = args;
  if (!id) throw new SimUserError("解説の名前を付けてください。例: sim lesson <解説の名前>（一覧は sim course）");
  const lesson = deps.content.lessons.find((l) => l.id === id);
  if (!lesson) throw new SimUserError(`解説「${id}」は見つかりません。sim course で名前を確かめてください。`);
  // 画面では「読んだ ✓」か「次へ」で読んだことになる。sim にボタンはないので、目次か節を見せたら読んだことにする
  if (part === undefined) {
    markRead(deps.stateDir, lesson.id);
    return formatLessonToc(lesson, deps.content, { withCode: deps.persona === SKIMMER });
  }
  // 監督とメンターは全文を読む。学習者には出さない
  if (part === "all" && !isLearner(deps)) return formatLesson(lesson, deps.content);

  const count = lessonView(lesson).sections.length;
  const n = /^[0-9]+$/.test(part) ? Number(part) : NaN;
  if (!(n >= 1 && n <= count)) {
    throw new SimUserError(
      count === 0
        ? `この解説に節はありません。目次を見るには: sim lesson ${id}`
        : `この解説の節は 1〜${count} 番です。目次を見るには: sim lesson ${id}`,
    );
  }
  if (deps.persona === SKIMMER) {
    const read = readState(deps.stateDir).sectionsRead[id] ?? [];
    if (read.length > 0 && !read.includes(n)) {
      throw new SimRefusal(
        "skim-limit",
        [
          "この解説は、もう読み飛ばしました（目次とコードは見られます）。",
          `目次とコードを見るには: sim lesson ${id}`,
          `前に読んだ節を、もう一度読むには: sim lesson ${id} ${read[0]}`,
        ].join("\n"),
      );
    }
  }
  markRead(deps.stateDir, lesson.id);
  updateState(deps.stateDir, (s) => addOnce((s.sectionsRead[id] ??= []), n));
  return formatLessonSection(lesson, deps.content, n);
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
  lesson: lessonCommand,
  try: tryCommand,
  assignment: assignmentCommand,
  run: runAssignment,
  submit: submitCommand,
};

interface Dispatched {
  exitCode: number;
  output: string;
  refused?: RefusalKind;
  log: CommandLog;
}

/** 作業用のフォルダの外を指す引数（/ か ~ から始まる、.. を含む） */
const isOutsideArg = (a: string) => a.startsWith("/") || a.startsWith("~") || /(^|\/)\.\.(\/|$)/.test(a);

/**
 * 学習者が、作業用のフォルダの外を指す引数を渡したときの文。引数は出さない
 * （sim lesson ../../repo/* のように * が展開したリポジトリのファイル名を、エラーの文で返さないため）
 */
const OUTSIDE_ARG_MESSAGE =
  "/ や ~ から始まる名前と、.. を含む名前は使えません。解説と課題の名前は sim course で確かめ、フォルダは、いまいる場所からの名前で書きます。";

async function dispatch(argv: string[], deps: SimDeps): Promise<Dispatched> {
  const log: CommandLog = {};
  if (argv.length === 0) return { exitCode: 0, output: HELP_TEXT, log };
  const [name, ...args] = argv;
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) return { exitCode: 1, output: HELP_TEXT, log };
  if (isLearner(deps) && args.some(isOutsideArg)) return { exitCode: 1, output: `${OUTSIDE_ARG_MESSAGE}\n`, log };
  try {
    return { exitCode: 0, output: await command(args, deps, log), log };
  } catch (e) {
    if (e instanceof SimUserError) {
      const output = e.message.endsWith("\n") ? e.message : `${e.message}\n`;
      return e instanceof SimRefusal ? { exitCode: 1, output, refused: e.kind, log } : { exitCode: 1, output, log };
    }
    const output = e instanceof Error ? `${e.stack ?? e.message}\n` : `${String(e)}\n`;
    return { exitCode: 2, output, log };
  }
}

/** 命令を1つ実行し、結果を commands.jsonl に追記する。0 = ok, 1 = 学習者向けのエラー, 2 = 中のエラー */
export async function runCommand(argv: string[], deps: SimDeps): Promise<{ exitCode: number; output: string }> {
  const { refused, log, ...result } = await dispatch(argv, deps);
  appendJsonl(path.join(deps.stateDir, "commands.jsonl"), {
    ts: deps.now().toISOString(),
    argv,
    exitCode: result.exitCode,
    output: result.output,
    // 関所で断ったときだけ。sim:summary が数える
    ...(refused ? { refused } : {}),
    // ime のペルソナで、ファイルに入れたまちがい。監督が読む
    ...(log.injected ? { injected: log.injected } : {}),
  } satisfies CommandRecord);
  return result;
}

export function depsFromEnv(env: NodeJS.ProcessEnv): SimDeps {
  return {
    content: loadSimContent(REPO_ROOT),
    stateDir: env.SIM_STATE_DIR || path.join(REPO_ROOT, "sim-runs/manual/manual"),
    callerCwd: env.INIT_CWD || process.cwd(),
    workDir: env.SIM_WORK_DIR || null,
    persona: env.SIM_PERSONA || null,
    now: () => new Date(),
    withRunner: withSimBrowser,
  };
}
