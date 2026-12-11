import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type { GradeResult } from "../grading/grade";
import type { Assignment } from "./schema";

export const MISTAKE_TYPES = [
  "typo",
  "fullwidth",
  "misconception",
  "misread",
  "off-syllabus",
  "off-by-one",
  "incomplete",
  "reflection-mismatch",
  "copied",
  "correct",
] as const;
export type MistakeType = (typeof MISTAKE_TYPES)[number];

export interface MistakeEntry {
  id: string;
  type: MistakeType;
  html: string;
  css: string;
  js: string;
  reflection: string;
  hits: string[];
  explain: string;
  /** 考察の AI 採点で、指示文に載せる手本にする（設計 2026-12-10 §10）。候補にもテストの問題集にも使わない */
  example?: boolean;
}

export interface MistakeBank {
  assignmentId: string;
  entries: MistakeEntry[];
  /** 読み込み元のファイル（loadMistakeFile が付ける） */
  filePath?: string;
}

export class MistakeFileError extends Error {
  constructor(
    public filePath: string,
    message: string,
  ) {
    super(`${filePath}: ${message}`);
    this.name = "MistakeFileError";
  }
}

const entrySchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    type: z.enum(MISTAKE_TYPES),
    html: z.string().default(""),
    css: z.string().default(""),
    js: z.string().default(""),
    reflection: z.string().default(""),
    hits: z.array(z.string().min(1)).default([]),
    explain: z.string().min(1),
    example: z.boolean().optional(),
  })
  .strict();

const fileSchema = z
  .object({
    assignment: z.string().min(1),
    entries: z.array(entrySchema),
  })
  .strict();

function defaultDir(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "content/mistakes");
}

// 全角空白（U+3000）は意味のある違いなので、ASCII の空白だけを無視する。
const squash = (s: string) => s.replace(/[ \t\r\n]+/g, "");

function checkEntries(filePath: string, entries: MistakeEntry[]): void {
  const ids = new Set<string>();
  const bodies = new Map<string, string>();
  for (const e of entries) {
    if (ids.has(e.id)) throw new MistakeFileError(filePath, `エントリ id「${e.id}」が重複しています`);
    ids.add(e.id);
    const dup = e.hits.find((h, i) => e.hits.indexOf(h) !== i);
    if (dup !== undefined) throw new MistakeFileError(filePath, `エントリ「${e.id}」の hits に「${dup}」が重複しています`);
    if (e.type === "correct" && e.hits.length > 0) {
      throw new MistakeFileError(filePath, `エントリ「${e.id}」は correct なのに hits が空ではありません`);
    }
    if (e.type !== "correct" && e.hits.length === 0) {
      throw new MistakeFileError(filePath, `エントリ「${e.id}」は correct 以外なので hits が必要です`);
    }
    const body = [e.html, e.css, e.js, e.reflection].map(squash).join("\u0000");
    const prev = bodies.get(body);
    if (prev !== undefined) {
      throw new MistakeFileError(
        filePath,
        `エントリ「${prev}」と「${e.id}」は空白を除くと同じ提出です`,
      );
    }
    bodies.set(body, e.id);
  }
}

/** 1 ファイルを読み、形・ファイル名・中身を確かめる。問題があれば MistakeFileError を投げる。 */
export function loadMistakeFile(filePath: string): MistakeBank {
  let data: unknown;
  try {
    data = parse(fs.readFileSync(filePath, "utf8"));
  } catch (e) {
    throw new MistakeFileError(filePath, `YAML を読めません（${(e as Error).message}）`);
  }
  const result = fileSchema.safeParse(data);
  if (!result.success) {
    const detail = result.error.issues
      .map((i) => `${i.path.join(".") || "(全体)"}: ${i.message}`)
      .join(" / ");
    throw new MistakeFileError(filePath, `形式が正しくありません（${detail}）`);
  }
  // ファイル名を課題 id にそろえる。同じ課題のファイルが2つあると、統計や検証で片方が消えるため。
  if (path.basename(filePath, ".yaml") !== result.data.assignment) {
    throw new MistakeFileError(filePath, `ファイル名と assignment「${result.data.assignment}」が一致しません`);
  }
  checkEntries(filePath, result.data.entries);
  return { assignmentId: result.data.assignment, entries: result.data.entries, filePath };
}

export function loadAllMistakeBanks(dir: string = defaultDir()): MistakeBank[] {
  let files: string[];
  try {
    files = fs.readdirSync(dir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new MistakeFileError(dir, `ディレクトリを読めません（${(e as Error).message}）`);
  }
  const yml = files.find((f) => f.endsWith(".yml"));
  if (yml !== undefined) throw new MistakeFileError(path.join(dir, yml), "拡張子は .yaml にしてください");
  return files
    .filter((f) => f.endsWith(".yaml"))
    .sort()
    .map((file) => loadMistakeFile(path.join(dir, file)));
}

const bankCache = new Map<string, MistakeBank | null>();
const ASSIGNMENT_ID = /^[a-z0-9][a-z0-9-]*$/;

/**
 * 課題 1 つ分の保存庫を実行時に読む（考察の AI 採点の手本・候補に使う）。プロセスの中でキャッシュする。
 * 無い・読めない・壊れているときは console.error して null を返す（投げない）。採点は手本・候補なしで続ける。
 */
export function getMistakeBank(assignmentId: string, dir: string = defaultDir()): MistakeBank | null {
  const key = `${dir}\u0000${assignmentId}`;
  const cached = bankCache.get(key);
  if (cached !== undefined) return cached;
  let bank: MistakeBank | null = null;
  if (!ASSIGNMENT_ID.test(assignmentId)) {
    console.error(`間違い方の保存庫: 課題 id「${assignmentId}」は読めない形です`);
  } else {
    try {
      bank = loadMistakeFile(path.join(dir, `${assignmentId}.yaml`));
    } catch (e) {
      console.error(`間違い方の保存庫を読めません: ${(e as Error).message}`);
    }
  }
  bankCache.set(key, bank);
  return bank;
}

const byId = (a: MistakeEntry, b: MistakeEntry) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** hits が空でなく、すべて考察（ai）の基準に入る例か */
function isReflectionOnly(e: MistakeEntry, aiIds: ReadonlySet<string>): boolean {
  return e.hits.length > 0 && e.hits.every((h) => aiIds.has(h));
}

/** 指示文に載せる手本。example: true の例を id 順に max 件。 */
export function reflectionExamples(bank: MistakeBank, max: number): MistakeEntry[] {
  return bank.entries
    .filter((e) => e.example === true)
    .sort(byId)
    .slice(0, Math.max(0, max));
}

/** AI が選ぶ間違いの候補。hits がすべて考察の基準の例（example を除く）を id 順に max 件。 */
export function reflectionCandidates(
  bank: MistakeBank,
  aiCriterionIds: string[],
  max: number,
): { id: string; explain: string }[] {
  const aiIds = new Set(aiCriterionIds);
  return bank.entries
    .filter((e) => e.example !== true && isReflectionOnly(e, aiIds))
    .sort(byId)
    .slice(0, Math.max(0, max))
    .map((e) => ({ id: e.id, explain: e.explain }));
}

const MAX_EXAMPLES_PER_ASSIGNMENT = 3;

/** 手本（example: true）の付け方を調べる。エラーメッセージの配列を返す（空なら問題なし）。 */
export function checkMistakeExamples(banks: MistakeBank[], assignments: Assignment[]): string[] {
  const errors: string[] = [];
  const byAssignment = new Map(assignments.map((a) => [a.id, a]));
  for (const bank of banks) {
    const file = bank.filePath ?? `content/mistakes/${bank.assignmentId}.yaml`;
    const assignment = byAssignment.get(bank.assignmentId);
    // 課題が無いことは checkMistakeRefs が報告する
    if (!assignment) continue;
    const aiIds = new Set(assignment.criteria.filter((c) => c.check.type === "ai").map((c) => c.id));
    const examples = bank.entries.filter((e) => e.example === true);
    if (examples.length > MAX_EXAMPLES_PER_ASSIGNMENT) {
      errors.push(
        `${file}: example: true は課題ごとに ${MAX_EXAMPLES_PER_ASSIGNMENT} 件までです（今は ${examples.length} 件）`,
      );
    }
    for (const e of examples) {
      if (e.type !== "correct" && !isReflectionOnly(e, aiIds)) {
        errors.push(
          `${file}: エントリ「${e.id}」に example: true がありますが、correct でも考察だけの例でもありません`,
        );
      }
    }
    if (aiIds.size > 0 && reflectionCandidates(bank, [...aiIds], 1).length === 0) {
      errors.push(`${file}: example でない考察だけの例（AI の候補）が 1 件もありません`);
    }
  }
  return errors;
}

/** 保存庫が実在する課題・基準を指しているか調べる。エラーメッセージの配列を返す（空なら問題なし）。 */
export function checkMistakeRefs(banks: MistakeBank[], assignments: Assignment[]): string[] {
  const errors: string[] = [];
  const byId = new Map(assignments.map((a) => [a.id, a]));
  for (const bank of banks) {
    const file = bank.filePath ?? `content/mistakes/${bank.assignmentId}.yaml`;
    const assignment = byId.get(bank.assignmentId);
    if (!assignment) {
      errors.push(`${file}: assignment「${bank.assignmentId}」に合う課題が content/assignments にありません`);
      continue;
    }
    const criterionIds = new Set(assignment.criteria.map((c) => c.id));
    const aiIds = new Set(assignment.criteria.filter((c) => c.check.type === "ai").map((c) => c.id));
    for (const e of bank.entries) {
      if (e.type === "reflection-mismatch") {
        for (const h of e.hits.filter((x) => criterionIds.has(x) && !aiIds.has(x))) {
          errors.push(`${file}: エントリ「${e.id}」は reflection-mismatch なので、hits は ai の基準だけにしてください（「${h}」は違います）`);
        }
      }
      for (const h of e.hits) {
        if (!criterionIds.has(h)) {
          errors.push(`${file}: エントリ「${e.id}」の hits にある基準「${h}」が課題「${assignment.id}」にありません`);
        }
      }
    }
  }
  return errors;
}

/** プログラム採点（ai 以外）の違反と、エントリの hits（ai を除く）を突き合わせる。 */
export function compareLabels(
  assignment: Assignment,
  entry: MistakeEntry,
  result: GradeResult,
): { ok: boolean; missing: string[]; unexpected: string[] } {
  const aiIds = new Set(assignment.criteria.filter((c) => c.check.type === "ai").map((c) => c.id));
  const violated = new Set(
    result.judgments.filter((j) => j.status === "violated" && !aiIds.has(j.criterionId)).map((j) => j.criterionId),
  );
  const labeled = new Set(entry.hits.filter((h) => !aiIds.has(h)));
  const missing = [...labeled].filter((id) => !violated.has(id));
  const unexpected = [...violated].filter((id) => !labeled.has(id));
  return { ok: missing.length === 0 && unexpected.length === 0, missing, unexpected };
}
