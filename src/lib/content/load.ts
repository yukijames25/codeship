import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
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

export function loadAllAssignments(dir: string = defaultDir()): Assignment[] {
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

let cache: Assignment[] | null = null;

export function getAssignment(id: string): Assignment | null {
  // 開発中は YAML の編集をすぐ反映するため、本番だけキャッシュする。
  const list =
    process.env.NODE_ENV === "production" ? (cache ??= loadAllAssignments()) : loadAllAssignments();
  return list.find((a) => a.id === id) ?? null;
}
