import fs from "node:fs";
import path from "node:path";
import type { GradeResult } from "../../src/lib/grading/grade";
import type { RunResult } from "../../src/lib/runner/srcdoc";
import { MISTAKE_FILES, SLIP_KINDS, type InjectedMistake, type MistakeMemory, type SlipMemory } from "./inject";
import type { OffSyllabus } from "./syllabus";

/** submissions.jsonl の1行 */
export interface SubmissionRecord {
  ts: string;
  runId: string;
  persona: string;
  assignmentId: string;
  /** その課題の何回目の提出か（1 から） */
  attempt: number;
  contentVersion: string;
  html: string;
  css: string;
  js: string;
  reflection: string;
  run: RunResult;
  result: GradeResult;
  offSyllabus: OffSyllabus;
}

/** sim が関所で断った種類。commands.jsonl の refused に残し、sim:summary が数える */
export const REFUSAL_KINDS = [
  "submit-before-run",
  "assignment-before-try",
  "skim-limit",
  "assignment-pass",
  "submit-pass",
  "same-shell",
  "same-turn",
] as const;
export type RefusalKind = (typeof REFUSAL_KINDS)[number];

/** commands.jsonl の1行 */
export interface CommandRecord {
  ts: string;
  argv: string[];
  exitCode: number;
  output: string;
  refused?: RefusalKind;
  /**
   * 学習者のペルソナで、この命令の前に道具がファイルに入れたまちがい（入れたときだけ）。
   * ime の全角は1文字ずつ（from → to が記号）、うっかり（isSlipKey）は1件で、from → to が行
   */
  injected?: InjectedMistake[];
  /** 学習者のペルソナで、この run で初めて直したと分かったまちがいの key（ime の全角・うっかり）。古い記録には無い */
  fixed?: string[];
  /** 学習者のとき、wrapper が呼ばれた時刻と、前の sim が終わった時刻の間（ms）。どちらかが無ければ書かない */
  gapMs?: number;
  /** sim run の操作の試し（■ 操作の結果）が失敗したときのエラーの文。学習者の出力には出さない */
  operateError?: string;
}

export interface SimState {
  readLessons: string[];
  /** 解説ごとに、本文を出した節の番号（sim lesson <id> <節>） */
  sectionsRead: Record<string, number[]>;
  /** sim try が動いた解説 */
  triedLessons: string[];
  /** 課題ごとに、ime のまちがいを入れた場所と、学習者が直した場所 */
  imeMistakes: Record<string, MistakeMemory>;
  /** 課題ごとに、全ペルソナに入れたうっかり（1つだけ）と、学習者が直したか */
  slips: Record<string, SlipMemory>;
  /**
   * いちばん新しい合言葉（学習者のときだけ）。assignment は、いちばん新しい sim try で出したもの。
   * submit は課題ごとに、いちばん新しい sim run で出したものと、そのときの中身（html・css・js）のハッシュ
   */
  passes: SimPasses;
  /** 前の sim を呼んだシェル（"<pid>:<開始時刻>"）。同じシェルからの2回目を断るのに使う */
  lastShell: string | null;
  /** 前の sim が終わった時刻（ms。学習者のときだけ書く）。断った命令でも書く。古い state.json は null */
  lastEndedAt: number | null;
}

export interface SimPasses {
  assignment: string | null;
  submit: Record<string, { value: string; hash: string }>;
}

const STATE_FILE = "state.json";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function stringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function recordOf<T>(v: unknown, item: (x: unknown) => x is T): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  if (!isRecord(v)) return out;
  for (const [k, list] of Object.entries(v)) if (Array.isArray(list)) out[k] = list.filter(item);
  return out;
}

function mistakeMemories(v: unknown): Record<string, MistakeMemory> {
  const out: Record<string, MistakeMemory> = {};
  if (!isRecord(v)) return out;
  for (const [k, m] of Object.entries(v)) {
    if (isRecord(m)) out[k] = { injected: stringArray(m.injected), fixed: stringArray(m.fixed) };
  }
  return out;
}

function slipMemories(v: unknown): Record<string, SlipMemory> {
  const out: Record<string, SlipMemory> = {};
  if (!isRecord(v)) return out;
  for (const [k, m] of Object.entries(v)) {
    if (
      isRecord(m) &&
      (SLIP_KINDS as readonly unknown[]).includes(m.kind) &&
      (MISTAKE_FILES as readonly unknown[]).includes(m.file) &&
      typeof m.key === "string" &&
      typeof m.after === "string" &&
      typeof m.fixed === "boolean"
    ) {
      out[k] = { kind: m.kind as SlipMemory["kind"], file: m.file as SlipMemory["file"], key: m.key, after: m.after, fixed: m.fixed };
    }
  }
  return out;
}

function simPasses(v: unknown): SimPasses {
  const d = isRecord(v) ? v : {};
  const submit: SimPasses["submit"] = {};
  if (isRecord(d.submit)) {
    for (const [k, p] of Object.entries(d.submit)) {
      if (isRecord(p) && typeof p.value === "string" && typeof p.hash === "string") submit[k] = { value: p.value, hash: p.hash };
    }
  }
  return { assignment: typeof d.assignment === "string" ? d.assignment : null, submit };
}

export function readState(stateDir: string): SimState {
  const file = path.join(stateDir, STATE_FILE);
  const data: unknown = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const d = isRecord(data) ? data : {};
  return {
    readLessons: stringArray(d.readLessons),
    sectionsRead: recordOf(d.sectionsRead, (x): x is number => typeof x === "number"),
    triedLessons: stringArray(d.triedLessons),
    imeMistakes: mistakeMemories(d.imeMistakes),
    slips: slipMemories(d.slips),
    passes: simPasses(d.passes),
    lastShell: typeof d.lastShell === "string" ? d.lastShell : null,
    lastEndedAt: typeof d.lastEndedAt === "number" && Number.isFinite(d.lastEndedAt) ? d.lastEndedAt : null,
  };
}

/** state.json を読み、change で書きかえて保存する */
export function updateState(stateDir: string, change: (state: SimState) => void): void {
  const state = readState(stateDir);
  change(state);
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, STATE_FILE), JSON.stringify(state, null, 2) + "\n");
}

/** 配列に無ければ足す */
export function addOnce<T>(list: T[], value: T): void {
  if (!list.includes(value)) list.push(value);
}

export function markRead(stateDir: string, lessonId: string): void {
  if (readState(stateDir).readLessons.includes(lessonId)) return;
  updateState(stateDir, (s) => addOnce(s.readLessons, lessonId));
}

export function appendJsonl(file: string, record: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(record) + "\n");
}

export function readJsonl<T>(file: string): T[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as T);
}
