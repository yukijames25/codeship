import { createHash, randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DAILY_SUBMISSION_LIMIT } from "../../src/config/limits";
import type { Assignment } from "../../src/lib/content/schema";
import { todayInTokyo } from "../../src/lib/dates";
import { gradeSubmission, scoreFromJudgments, type GradeResult } from "../../src/lib/grading/grade";
import { ruleForEmptyReflection } from "../../src/lib/grading/reflection-plan";
import { BAD_REQUEST_MESSAGE, LIMIT_MESSAGE, NOT_FOUND_MESSAGE } from "../../src/lib/submissions/messages";
import { submissionRequestSchema } from "../../src/lib/submissions/request";
import type { TryFiles } from "../../src/lib/content/try-block";
import type { RunResult } from "../../src/lib/runner/srcdoc";
import { readLearnerFiles, withSimBrowser } from "./browser";
import { formatAssignment, formatResult, runHintLine } from "./assignment-text";
import { loadSimContent, type SimContent } from "./content";
import { formatCourse } from "./course-text";
import {
  IME_PERSONA,
  MISTAKE_FILES,
  injectImeCss,
  injectImeMistakes,
  injectSlip,
  MISTAKE_ATTEMPTS,
  mistakeSeed,
  type InjectedMistake,
  type InjectionResult,
  type MistakeFiles,
  type SlipResult,
} from "./inject";
import { extractTryExamples, firstTryLessonOfDay, formatLesson, formatLessonSection, formatLessonToc, lessonView } from "./lesson-text";
import { REPO_ROOT, resolveLearnerDir } from "./paths";
import { BUSY_STALE_MS, SAME_SHELL_MESSAGE, SAME_TURN_MESSAGE, SAME_TURN_MS, parseCalledAt } from "./same-turn";
import { formatOperations, type OperationFacts } from "./operate";
import { formatRunOutput, formatTryOutput } from "./run-text";
import { buildSyllabus, checkOffSyllabus, separateInjectedUnparsed } from "./syllabus";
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

export type SimRun = (
  files: TryFiles,
  assignment: Assignment | null,
  o?: {
    screenshot?: string;
    /** 課題の台本（runSteps）どおりに動かす。提出（sim submit）のときだけ true */
    steps?: boolean;
    onOperations?: (f: OperationFacts) => void;
    /** 操作の試しが失敗したときのエラーの文。学習者には見せず、commands.jsonl に残す */
    onOperateError?: (message: string) => void;
  },
) => Promise<RunResult>;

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
  /** 合言葉を1つ作る。既定は randomPass（テストでは決まった列を渡す） */
  newPass?: () => string;
  /**
   * sim を呼んだシェル（"<pid>:<開始時刻>"、shellKeyOf）。学習者のとき、前の sim と同じなら断る。
   * null なら判定しない（wrapper を通っていないとき）
   */
  shellKey?: string | null;
  /** wrapper が呼ばれた時刻（ms。SIM_CALLED_AT）。null・無しなら、前の sim との間は測らない */
  calledAt?: number | null;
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
  sim assignment <課題の名前> <合言葉>   課題の画面を開く（書く場所のフォルダができます）
  sim run <課題の名前> <フォルダ>        「実行」ボタン
  sim submit <課題の名前> <フォルダ> <合言葉>  「提出」ボタン
順番の決まり:
  課題を開く前に、その日の解説の「動かしてみる」を1つ以上動かします（sim try）。
  提出の前に、同じ中身で「実行」をします（sim run）。書きかえたら、もう一度 sim run をします。
  合言葉は、sim try と sim run の結果の最後に出ます。そこに出た命令を、そのまま打ちます。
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

/** 合言葉に使う文字（見まちがえやすい i・l・o・0・1 を除く） */
export const PASS_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** 3文字の合言葉。sim try と sim run のたびに新しく作る */
export function randomPass(): string {
  let out = "";
  for (let i = 0; i < 3; i++) out += PASS_ALPHABET[randomInt(PASS_ALPHABET.length)];
  return out;
}

const newPass = (deps: SimDeps) => (deps.newPass ?? randomPass)();

function readProcStat(pid: string): string | null {
  try {
    return fs.readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch {
    return null;
  }
}

/** sim を呼んだ親として、同じシェルの判定をする名前 */
const SHELL_NAMES = new Set(["bash", "sh", "dash", "zsh"]);

/**
 * シェルを見分ける "<pid>:<開始時刻>"。開始時刻は /proc/<pid>/stat の22番目の欄
 * （PID が使い回されても、別のシェルを同じとみなさないため）。読めなければ null。
 * 親がシェルでなければ（bash -c が最後の命令を exec して、node や claude が親になったとき）も null:
 * その親は呼ぶたびに同じなので、判定すると2回目からずっと断ってしまう。名前は stat の2番目の欄
 * （/proc/<pid>/comm と同じ値）を読む
 */
export function shellKeyOf(
  pid: string | undefined,
  readStat: (pid: string) => string | null = readProcStat,
): string | null {
  if (!pid || !/^[0-9]+$/.test(pid)) return null;
  const stat = readStat(pid);
  if (stat === null) return null;
  // 2番目の欄（名前）は空白や ) を含むことがあるので、最後の ) のあとを数える。) のあとは3番目の欄から
  const open = stat.indexOf("(");
  const close = stat.lastIndexOf(")");
  if (open < 0 || close < open || !SHELL_NAMES.has(stat.slice(open + 1, close))) return null;
  const start = stat.slice(close + 1).trim().split(/\s+/)[22 - 3];
  return start !== undefined && /^[0-9]+$/.test(start) ? `${pid}:${start}` : null;
}

/** 断りの文に出す命令の1語。sh でそのまま打てるように、要るときだけ ' で囲む */
function shellWord(w: string): string {
  return w !== "" && !/[\s'"\\$`*?;&|<>(){}[\]!#~]/.test(w) ? w : `'${w.replaceAll("'", `'\\''`)}'`;
}

/** run と submit で「同じ中身」かを見る。考察（reflection.txt）は入れない */
function contentHash(files: { html: string; css: string; js: string }): string {
  return createHash("sha256").update(JSON.stringify([files.html, files.css, files.js])).digest("hex");
}

/** 命令が commands.jsonl に足して残すもの。命令が断られても残す */
export interface CommandLog {
  injected?: InjectedMistake[];
  /** この run で初めて直したと分かったまちがいの key */
  fixed?: string[];
  operateError?: string;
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

/**
 * 中身だけを書きかえ、更新時刻は元のままにする。学習者の道具（Claude Code）は更新時刻が変わると
 * 「ファイルが外で書きかえられた」と差分つきで知らせるので、入れたまちがいが見えてしまう（r3・r5 で起きた）。
 * 整数ミリ秒で元と同じに戻す。Date で戻すと四捨五入で 1ms 新しくなることがあり（r5）、
 * 秒の数（mtimeMs / 1000）でも、小数の誤差（約 0.24µs）で切り捨てられ 1ms 古くなることがある（5万回に5回）。
 * そこで、元の整数ミリ秒 + 1µs を秒の数で渡す（誤差より大きく、1ms より十分小さい）。
 */
export function writeKeepingMtime(file: string, text: string): void {
  const before = fs.statSync(file);
  fs.writeFileSync(file, text);
  fs.utimesSync(file, before.atimeMs / 1000, (Math.floor(before.mtimeMs) + 0.001) / 1000);
}

/**
 * 学習者のファイルに、道具でまちがいを入れて書き戻す（inject.ts）。ime のペルソナには全角を先に、
 * どのペルソナにも、見えにくいうっかりを課題ごとに1つ、そのあとに入れる。
 * sim run でだけ、中身のハッシュを取る前にかける。submit ではかけない: submit は、前の run と同じ中身で
 * なければ断られ、その中身にはもう run で入れてあるから。こうすると、採点のあとに考察だけを書きかえた
 * 出し直しも、関所で断られない。課題の最初のコード（starter）と同じ行には入れない（学習者が打っていない）。
 * 種は提出の回数で決まる。3回目の提出からは入れない（前に入れたうっかりを直したかは、見る）。
 * SIM_PERSONA が無ければ（監督・メンター）、何も読まず何も書かない。
 */
function injectForLearner(
  assignment: Assignment,
  dir: string,
  files: { html: string; css: string; js: string; reflection: string },
  deps: SimDeps,
  log: CommandLog,
): { html: string; css: string; js: string; reflection: string } {
  const persona = deps.persona;
  if (!persona) return files;
  const id = assignment.id;
  const attempt = readJsonl<SubmissionRecord>(submissionsFile(deps.stateDir)).filter((s) => s.assignmentId === id).length + 1;
  const inject = attempt <= MISTAKE_ATTEMPTS;
  const state = readState(deps.stateDir);
  const seed = mistakeSeed(persona, id, attempt);
  const starter = { html: assignment.starter.html, css: assignment.starter.css, js: assignment.starter.js };
  let out: MistakeFiles = { html: files.html, css: files.css, js: files.js };

  let ime: InjectionResult | null = null;
  if (inject && persona === IME_PERSONA) {
    const memory = state.imeMistakes[id] ?? { injected: [], fixed: [] };
    const wide = injectImeMistakes(out, seed, memory, starter);
    const css = injectImeCss(wide.files, persona, id, attempt, memory, starter);
    ime = { files: css.files, injected: [...wide.injected, ...css.injected], fixed: [...wide.fixed, ...css.fixed] };
    out = ime.files;
  }
  const slipMemory = state.slips[id] ?? null;
  let slip: SlipResult | null = null;
  if (inject || slipMemory !== null) {
    slip = injectSlip(out, seed, slipMemory, starter);
    out = slip.files;
  }

  const imeChanged = ime !== null && (ime.injected.length > 0 || ime.fixed.length > 0);
  const slipChanged = slip !== null && slip.memory !== slipMemory;
  if (!imeChanged && !slipChanged) return files;
  for (const key of MISTAKE_FILES) if (out[key] !== files[key]) writeKeepingMtime(path.join(dir, key), out[key]);
  updateState(deps.stateDir, (s) => {
    if (ime && imeChanged) {
      const m = (s.imeMistakes[id] ??= { injected: [], fixed: [] });
      for (const k of ime.fixed) addOnce(m.fixed, k);
      for (const x of ime.injected) addOnce(m.injected, x.key);
    }
    if (slip?.memory && slipChanged) s.slips[id] = slip.memory;
  });
  const injected: InjectedMistake[] = [...(ime?.injected ?? []), ...(slip?.injected ? [slip.injected] : [])];
  if (injected.length > 0) log.injected = injected;
  // この run で初めて直したと分かったまちがい（slip は記憶が fixed に変わったとき）
  const fixed = [
    ...(ime?.fixed ?? []),
    ...(slipMemory !== null && !slipMemory.fixed && slip?.memory?.fixed ? [slipMemory.key] : []),
  ];
  if (fixed.length > 0) log.fixed = fixed;
  return { ...files, ...out };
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
  const output = notice + formatTryOutput(n, files, result);
  if (!isLearner(deps)) return output;
  const pass = newPass(deps);
  updateState(deps.stateDir, (s) => {
    s.passes.assignment = pass;
  });
  const { next, others } = nextAssignments(lesson.day, deps);
  const othersLine =
    next && others.length > 0
      ? `同じ合言葉で、この日のほかの課題も開けます: ${others.map((a) => `sim assignment ${a.id} ${pass}`).join(" / ")}\n`
      : "";
  return (
    output +
    "\n" +
    othersLine +
    (next
      ? `課題を開くには、次の命令を打ちます: sim assignment ${next.id} ${pass}\n`
      : `課題を開くときの合言葉: ${pass}（sim assignment <課題の名前> ${pass}）\n`)
  );
};

/**
 * その日の課題のうち、try の最後の行で勧めるもの。
 * まだ1回も提出していない最初の課題を先にし、ぜんぶ提出ずみなら、最初の満点でない課題。others は、その日のほかの課題
 */
function nextAssignments(day: number, deps: SimDeps): { next: Assignment | undefined; others: Assignment[] } {
  const submissions = readJsonl<SubmissionRecord>(submissionsFile(deps.stateDir));
  // 暫定（partial）でも、点が満点なら満点とみなす（sim course の「最高点」と同じ見方）
  const full = (a: Assignment) => submissions.some((s) => s.assignmentId === a.id && s.result.score >= a.points);
  const submitted = (a: Assignment) => submissions.some((s) => s.assignmentId === a.id);
  const all = (deps.content.course.find((d) => d.day === day)?.items ?? []).flatMap((i) =>
    i.kind === "assignment" ? [i.assignment] : [],
  );
  const next = all.find((a) => !submitted(a)) ?? all.find((a) => !full(a));
  return { next, others: all.filter((a) => a !== next) };
}

const runAssignment: SimCommand = async (args, deps, log) => {
  const [id, dirArg] = args;
  if (!id || dirArg === undefined) {
    throw new SimUserError("課題の名前とフォルダを付けてください。例: sim run <課題の名前> <フォルダ>");
  }
  const assignment = deps.content.assignments.find((a) => a.id === id);
  if (!assignment) throw new SimUserError(`課題「${id}」は見つかりません`);
  const dir = learnerDir(dirArg, deps);
  const { html, css, js } = injectForLearner(assignment, dir, readLearnerFiles(dir, dirArg), deps, log);
  // 画面の画像は、学習者のファイルではない。採点にも中身のハッシュにも入れない
  // 操作の試しは、これらが決まったあとの、使い捨ての iframe だけで行う（結果は変えない）
  let facts: OperationFacts | null = null;
  const result = await deps.withRunner((run) =>
    run({ html, css, js }, assignment, {
      screenshot: path.join(dir, "screen.png"),
      onOperations: (f) => {
        facts = f;
      },
      onOperateError: (message) => {
        log.operateError = message;
      },
    }),
  );
  const ops = facts ? formatOperations(facts) : "";
  const output = formatRunOutput(result) + (ops ? `\n${ops}\n` : "");
  const shot = `画面の画像: ${path.posix.join(dirArg, "screen.png")}（ファイルを読む道具で開くと、実行結果の画面が見られます）\n`;
  if (!isLearner(deps)) return output + shot;
  const pass = newPass(deps);
  const hash = contentHash({ html, css, js });
  updateState(deps.stateDir, (s) => {
    s.passes.submit[id] = { value: pass, hash };
  });
  return (
    output +
    shot +
    `\n提出するには、次の命令を打ちます: sim submit ${id} ${shellWord(dirArg)} ${pass}\n`
  );
};

const assignmentCommand: SimCommand = async (args, deps) => {
  const [id, pass] = args;
  if (!id) throw new SimUserError("課題の名前を付けてください。例: sim assignment <課題の名前>（一覧は sim course）");
  const assignment = deps.content.assignments.find((a) => a.id === id);
  if (!assignment) throw new SimUserError(`課題「${id}」は見つかりません。sim course で名前を確かめてください。`);
  if (isLearner(deps)) checkAssignmentGates(assignment, pass, deps);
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
  return formatAssignment(assignment, deps.content) + "\n" + notice + runHintLine(id);
};

/**
 * その課題の日の解説に「動かしてみる」があるとき、どれも try していないか、いちばん新しい try の合言葉が
 * 無ければ断る。その日に「動かしてみる」が無ければ、どちらも見ない（合言葉を出す try が無いので）
 */
function checkAssignmentGates(assignment: Assignment, pass: string | undefined, deps: SimDeps): void {
  const day = deps.content.course.find((d) => d.day === assignment.day);
  const lessons = (day?.items ?? []).flatMap((i) => (i.kind === "lesson" ? [i.lesson] : []));
  const withTries = lessons.filter((l) => extractTryExamples(l.body).length > 0);
  // sim course と解説の「次へ」が出す try の命令（openAssignmentCommand）と同じ解説
  const first = firstTryLessonOfDay(deps.content, assignment.day);
  if (!first) return;
  const state = readState(deps.stateDir);
  const nextLine = `次の命令を打ちます: sim try ${first.id} 1`;
  if (!withTries.some((l) => state.triedLessons.includes(l.id))) {
    throw new SimRefusal(
      "assignment-before-try",
      [`課題を開く前に、解説『${first.title}』の「動かしてみる」を動かしましょう。`, nextLine].join("\n"),
    );
  }
  if (pass !== undefined && pass === state.passes.assignment) return;
  throw new SimRefusal(
    "assignment-pass",
    [
      pass === undefined
        ? "課題を開くには、合言葉が要ります。合言葉は、sim try の結果の最後に出ます。"
        : "この合言葉は古いか、ちがいます。いちばん新しい sim try の結果の最後に出た命令を、そのまま打ちます。",
      nextLine,
    ].join("\n"),
  );
}

/** その課題の sim run が入れたまちがいを、commands.jsonl から全部集める */
function injectedFor(deps: SimDeps, id: string): InjectedMistake[] {
  return readJsonl<CommandRecord>(path.join(deps.stateDir, "commands.jsonl"))
    .filter((c) => c.argv[0] === "run" && c.argv[1] === id)
    .flatMap((c) => c.injected ?? []);
}

const submitCommand: SimCommand = async (args, deps) => {
  const [id, dirArg, pass] = args;
  if (!id || dirArg === undefined) {
    throw new SimUserError("課題の名前とフォルダを付けてください。例: sim submit <課題の名前> <フォルダ> <合言葉>");
  }
  // handleSubmission と同じ順: 形 → 課題 → 回数 → 採点 → 保存
  const assignment = deps.content.assignments.find((a) => a.id === id);
  if (!assignment) throw new SimUserError(NOT_FOUND_MESSAGE);
  const dir = learnerDir(dirArg, deps);
  // まちがいは入れない（run で入れた中身と同じでなければ、下の関所で断る）
  const files = readLearnerFiles(dir, dirArg);
  if (isLearner(deps)) checkSubmitGates(id, dirArg, contentHash(files), pass, deps);
  // 本番の提出と同じく、台本があれば台本どおりに動かす（sim run では動かさない）
  const run = await deps.withRunner((r) =>
    r({ html: files.html, css: files.css, js: files.js }, assignment, { steps: true }),
  );
  const parsed = submissionRequestSchema.safeParse({ assignmentId: id, ...files, run });
  if (!parsed.success) throw new SimUserError(`${BAD_REQUEST_MESSAGE}\n書いた内容はフォルダに残っています`);
  const req = parsed.data;

  const file = submissionsFile(deps.stateDir);
  const past = readJsonl<SubmissionRecord>(file);
  const today = todayInTokyo(deps.now());
  if (past.filter((s) => todayInTokyo(new Date(s.ts)) === today).length >= DAILY_SUBMISSION_LIMIT) {
    throw new SimUserError(LIMIT_MESSAGE);
  }

  // handleSubmission と同じく、空白だけの考察は rule の ✗ にする。AI の採点はしない（書いた考察は暫定のまま）
  const graded = gradeSubmission(assignment, req);
  const aiCriterionIds = assignment.criteria.filter((c) => c.check.type === "ai").map((c) => c.id);
  const judgments = ruleForEmptyReflection(graded.judgments, aiCriterionIds, req.reflection);
  const result: GradeResult = {
    judgments,
    maxScore: graded.maxScore,
    ...scoreFromJudgments(judgments, graded.maxScore),
  };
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
    // 道具が入れたまちがいで読めなくなったファイルは、unparsedInjected に分ける（学習者のものに数えない）
    offSyllabus: separateInjectedUnparsed(checkOffSyllabus(buildSyllabus(deps.content), id, req), req, injectedFor(deps, id)),
  } satisfies SubmissionRecord);
  return formatResult(result);
};

/**
 * 学習者の提出の関所。中身が、その課題のいちばん新しい sim run と同じでなければ断る（submit-before-run）。
 * 同じでも、その run で出した合言葉でなければ断る（submit-pass）。合言葉は使っても消えないので、
 * 考察だけを書きかえた出し直しは、同じ合言葉で通る
 */
function checkSubmitGates(id: string, dirArg: string, hash: string, pass: string | undefined, deps: SimDeps): void {
  const latest = readState(deps.stateDir).passes.submit[id];
  const nextLine = `次の命令を打ちます: sim run ${id} ${shellWord(dirArg)}`;
  if (latest?.hash !== hash) {
    throw new SimRefusal(
      "submit-before-run",
      [
        `提出の前に、sim run ${id} ${shellWord(dirArg)} で実行結果を確かめましょう。`,
        "（書きかえたあとは、もう一度 sim run をしてから提出します）",
        nextLine,
      ].join("\n"),
    );
  }
  if (pass !== undefined && pass === latest.value) return;
  throw new SimRefusal(
    "submit-pass",
    [
      pass === undefined
        ? "提出するには、合言葉が要ります。合言葉は、sim run の結果の最後に出ます。"
        : "この合言葉は古いか、ちがいます。いちばん新しい sim run の結果の最後に出た命令を、そのまま打ちます。",
      nextLine,
    ].join("\n"),
  );
}

const lessonCommand: SimCommand = async (args, deps) => {
  const [id, part] = args;
  if (!id) throw new SimUserError("解説の名前を付けてください。例: sim lesson <解説の名前>（一覧は sim course）");
  const lesson = deps.content.lessons.find((l) => l.id === id);
  if (!lesson) throw new SimUserError(`解説「${id}」は見つかりません。sim course で名前を確かめてください。`);
  // 画面では「読んだ ✓」か「次へ」で読んだことになる。sim にボタンはないので、目次か節を見せたら読んだことにする
  if (part === undefined) {
    markRead(deps.stateDir, lesson.id);
    return formatLessonToc(lesson, deps.content, { withCode: deps.persona === SKIMMER, learner: isLearner(deps) });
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
          "この解説は、もう読み飛ばしました（目次とコードのはじめは見られます）。",
          `目次とコードを見るには: sim lesson ${id}`,
          `前に読んだ節を、もう一度読むには: sim lesson ${id} ${read[0]}`,
        ].join("\n"),
      );
    }
  }
  markRead(deps.stateDir, lesson.id);
  updateState(deps.stateDir, (s) => addOnce((s.sectionsRead[id] ??= []), n));
  return formatLessonSection(lesson, deps.content, n, isLearner(deps));
};

/** 命令の表。あとの命令はここに足す */
export const COMMANDS: Record<string, SimCommand> = {
  help: async () => HELP_TEXT,
  course: async (_args, deps) =>
    formatCourse(
      deps.content,
      readState(deps.stateDir).readLessons,
      readJsonl<SubmissionRecord>(submissionsFile(deps.stateDir)),
      isLearner(deps),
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

/** 断りの文。次の行は、そのまま打てる命令（外を指す引数は、断りの文でも出さない） */
function refusalOutput(message: string, argv: string[]): string {
  return argv.some(isOutsideArg)
    ? `${message}\n${OUTSIDE_ARG_MESSAGE}\n`
    : `${message}\n次の命令を打ちます: ${["sim", ...argv.map(shellWord)].join(" ")}\n`;
}

/**
 * 学習者が、前の sim と同じシェル（1回の Bash で sim; sim とつないだもの）から呼んだら true。
 * そうでなければ、このシェルを覚えて false
 */
function isSameShell(deps: SimDeps): boolean {
  // パイプや & で同時に動いた2つ、( ) のサブシェルは見分けられない。それは合言葉の関所と transcript の判定が受け持つ
  const key = deps.shellKey;
  if (!isLearner(deps) || !key) return false;
  if (readState(deps.stateDir).lastShell === key) return true;
  updateState(deps.stateDir, (s) => {
    s.lastShell = key;
  });
  return false;
}

async function dispatch(argv: string[], deps: SimDeps, gapMs: number | undefined): Promise<Dispatched> {
  const log: CommandLog = {};
  if (isSameShell(deps)) return { exitCode: 1, output: refusalOutput(SAME_SHELL_MESSAGE, argv), refused: "same-shell", log };
  // 前の sim が終わってすぐ（負の値＝終わる前を含む）は、同じ発言の並列
  if (gapMs !== undefined && gapMs < SAME_TURN_MS) {
    return { exitCode: 1, output: refusalOutput(SAME_TURN_MESSAGE, argv), refused: "same-turn", log };
  }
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

/** sim.lock を作る。作れたら true。新しいロックがあれば false。古いロック（落ちた sim の残り）は消して取り直す */
function acquireLock(file: string): boolean {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.closeSync(fs.openSync(file, "wx"));
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      try {
        // fs の更新時刻と比べるので、deps.now() ではなく実際の時計
        if (Date.now() - fs.statSync(file).mtimeMs < BUSY_STALE_MS) return false;
        fs.rmSync(file, { force: true });
      } catch {
        // 消えていた。もう一度作る
      }
    }
  }
  return false;
}

/** 命令を1つ実行し、結果を commands.jsonl に追記する。0 = ok, 1 = 学習者向けのエラー, 2 = 中のエラー */
export async function runCommand(argv: string[], deps: SimDeps): Promise<{ exitCode: number; output: string }> {
  const learner = isLearner(deps);
  const commandsFile = path.join(deps.stateDir, "commands.jsonl");
  const record = (r: { exitCode: number; output: string }, extra: Partial<CommandRecord>) =>
    appendJsonl(commandsFile, {
      ts: deps.now().toISOString(),
      argv,
      exitCode: r.exitCode,
      output: r.output,
      ...extra,
    } satisfies CommandRecord);

  const lock = path.join(deps.stateDir, "sim.lock");
  if (learner && !acquireLock(lock)) {
    // 別の sim が動いている最中。state.json は、動いている sim が書くので触らない
    const busy = { exitCode: 1, output: refusalOutput(SAME_TURN_MESSAGE, argv) };
    record(busy, { refused: "same-turn" });
    return busy;
  }
  try {
    // 前の sim が終わった時刻。dispatch が state を書く前に読む
    const lastEndedAt = learner ? readState(deps.stateDir).lastEndedAt : null;
    const gapMs = lastEndedAt !== null && typeof deps.calledAt === "number" ? deps.calledAt - lastEndedAt : undefined;
    const { refused, log, ...result } = await dispatch(argv, deps, gapMs);
    record(result, {
      // 関所で断ったときだけ。sim:summary が数える
      ...(refused ? { refused } : {}),
      // 学習者のペルソナで、道具がファイルに入れたまちがい（ime の全角とうっかり）。監督が読む
      ...(log.injected ? { injected: log.injected } : {}),
      ...(log.fixed ? { fixed: log.fixed } : {}),
      // sim run の操作の試しが失敗したときのエラー（学習者には見せない）。監督が読む
      ...(log.operateError !== undefined ? { operateError: log.operateError } : {}),
      // 学習者の、前の sim が終わってから呼ばれるまで（ms）
      ...(gapMs !== undefined ? { gapMs } : {}),
    });
    // 断った命令でも、終わった時刻を残す。ロックを手放す前に書く
    if (learner) {
      const endedAt = deps.now().getTime();
      updateState(deps.stateDir, (s) => {
        s.lastEndedAt = endedAt;
      });
    }
    return result;
  } finally {
    if (learner) fs.rmSync(lock, { force: true });
  }
}

export function depsFromEnv(env: NodeJS.ProcessEnv): SimDeps {
  return {
    content: loadSimContent(REPO_ROOT),
    stateDir: env.SIM_STATE_DIR || path.join(REPO_ROOT, "sim-runs/manual/manual"),
    callerCwd: env.INIT_CWD || process.cwd(),
    workDir: env.SIM_WORK_DIR || null,
    persona: env.SIM_PERSONA || null,
    shellKey: shellKeyOf(env.SIM_SHELL_PID),
    calledAt: parseCalledAt(env.SIM_CALLED_AT),
    now: () => new Date(),
    withRunner: withSimBrowser,
  };
}
