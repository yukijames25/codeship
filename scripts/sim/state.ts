import fs from "node:fs";
import path from "node:path";
import type { GradeResult } from "../../src/lib/grading/grade";
import type { RunResult } from "../../src/lib/runner/srcdoc";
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

export interface SimState {
  readLessons: string[];
}

const STATE_FILE = "state.json";

export function readState(stateDir: string): SimState {
  const file = path.join(stateDir, STATE_FILE);
  if (!fs.existsSync(file)) return { readLessons: [] };
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<SimState>;
  return { readLessons: Array.isArray(data.readLessons) ? data.readLessons : [] };
}

export function markRead(stateDir: string, lessonId: string): void {
  const state = readState(stateDir);
  if (state.readLessons.includes(lessonId)) return;
  state.readLessons.push(lessonId);
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, STATE_FILE), JSON.stringify(state, null, 2) + "\n");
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
