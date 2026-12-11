import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { sortExtraAssignments } from "../course";
import { assignmentFileSchema, type Assignment } from "./schema";

export class AssignmentFileError extends Error {
  constructor(
    public filePath: string,
    message: string,
  ) {
    super(`${filePath}: ${message}`);
    this.name = "AssignmentFileError";
  }
}

function defaultDir(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "content/assignments");
}

/** content/assignments のすべての課題（必須と発展の両方）。id の重複は両方をまとめて調べる */
function readAssignments(dir: string): Assignment[] {
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch (e) {
    throw new AssignmentFileError(dir, `課題ディレクトリを読めません（${(e as Error).message}）`);
  }
  const files = entries.filter((f) => f.endsWith(".yaml")).sort();
  const byId = new Map<string, string>();
  const list: Assignment[] = [];

  for (const file of files) {
    const filePath = path.join(dir, file);
    const raw = fs.readFileSync(filePath, "utf8");
    let data: unknown;
    try {
      data = parse(raw);
    } catch (e) {
      throw new AssignmentFileError(filePath, `YAML を読めません（${(e as Error).message}）`);
    }
    const result = assignmentFileSchema.safeParse(data);
    if (!result.success) {
      const detail = result.error.issues
        .map((i) => `${i.path.join(".") || "(全体)"}: ${i.message}`)
        .join(" / ");
      throw new AssignmentFileError(filePath, `形式が正しくありません（${detail}）`);
    }
    const parsed = result.data;
    const prev = byId.get(parsed.id);
    if (prev) {
      throw new AssignmentFileError(filePath, `id「${parsed.id}」が ${prev} と重複しています`);
    }
    if (path.basename(file, ".yaml") !== parsed.id) {
      throw new AssignmentFileError(
        filePath,
        `ファイル名と id が一致しません（id: ${parsed.id}）`,
      );
    }
    byId.set(parsed.id, filePath);
    const seen = new Set<string>();
    for (const c of parsed.criteria) {
      if (seen.has(c.id)) {
        throw new AssignmentFileError(filePath, `基準の id「${c.id}」が重複しています`);
      }
      seen.add(c.id);
    }
    const contentVersion = createHash("sha256").update(raw).digest("hex").slice(0, 12);
    list.push({ ...parsed, contentVersion } as Assignment);
  }

  return list.sort((a, b) => a.day - b.day || a.order - b.order);
}

/**
 * 必須の課題（track: core）だけ。進み具合・開発期の開始・メンター一覧の数・コースの流れはこれを使う。
 * 発展課題は入れない（設計書 2026-12-11 D2）。
 */
export function loadAllAssignments(dir: string = defaultDir()): Assignment[] {
  return readAssignments(dir).filter((a) => a.track === "core");
}

/** 発展課題（track: extra）だけ。無ければ空。 */
export function loadExtraAssignments(dir: string = defaultDir()): Assignment[] {
  return sortExtraAssignments(readAssignments(dir).filter((a) => a.track === "extra"));
}

/** id で課題を1つ探す（キャッシュしない）。必須と発展の両方から探す。 */
export function findAssignment(id: string, dir: string = defaultDir()): Assignment | null {
  return readAssignments(dir).find((a) => a.id === id) ?? null;
}

let cache: Assignment[] | null = null;

/**
 * id で課題を1つ探す（課題ページ・提出・採点・考察の採点・メンター）。必須と発展の両方から探す。
 */
export function getAssignment(id: string): Assignment | null {
  // 開発中は YAML の編集をすぐ反映するため、本番だけキャッシュする。
  if (process.env.NODE_ENV !== "production") return findAssignment(id);
  cache ??= readAssignments(defaultDir());
  return cache.find((a) => a.id === id) ?? null;
}
