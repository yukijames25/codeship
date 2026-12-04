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
}

export interface MistakeBank {
  assignmentId: string;
  entries: MistakeEntry[];
  /** 読み込み元のファイル（loadAllMistakeBanks が付ける） */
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

export function loadAllMistakeBanks(dir: string = defaultDir()): MistakeBank[] {
  let files: string[];
  try {
    files = fs.readdirSync(dir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new MistakeFileError(dir, `ディレクトリを読めません（${(e as Error).message}）`);
  }
  const banks: MistakeBank[] = [];
  const yml = files.find((f) => f.endsWith(".yml"));
  if (yml !== undefined) throw new MistakeFileError(path.join(dir, yml), "拡張子は .yaml にしてください");
  for (const file of files.filter((f) => f.endsWith(".yaml")).sort()) {
    const filePath = path.join(dir, file);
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
    if (path.basename(file, ".yaml") !== result.data.assignment) {
      throw new MistakeFileError(filePath, `ファイル名と assignment「${result.data.assignment}」が一致しません`);
    }
    checkEntries(filePath, result.data.entries);
    banks.push({ assignmentId: result.data.assignment, entries: result.data.entries, filePath });
  }
  return banks;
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
