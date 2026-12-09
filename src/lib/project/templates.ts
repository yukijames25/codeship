import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type { ProjectFiles } from "./files";

export const TEMPLATE_IDS = ["empty", "shift"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

function templatesDir(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "content/project-templates");
}

/** dir の中のファイルを、prefix をつけたパスで files に入れる。フォルダは1段だけたどる */
function collect(dir: string, prefix: string, files: ProjectFiles): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (prefix === "") collect(path.join(dir, entry.name), `${entry.name}/`, files);
      continue;
    }
    // guide.yaml などはプロジェクトのファイルに入れない
    if (entry.isFile() && /\.(html|css|js)$/.test(entry.name)) {
      files[`${prefix}${entry.name}`] = fs.readFileSync(path.join(dir, entry.name), "utf8");
    }
  }
}

/**
 * プロジェクトの最初のファイルを、content/project-templates/<id>/ から読む。
 * shift の lib/*.js は templates/shift-privacy/ の写し（同じ中身であることはテストで確かめる）。
 */
export function loadProjectTemplate(id: TemplateId, dir: string = templatesDir()): ProjectFiles {
  if (!TEMPLATE_IDS.includes(id)) throw new Error(`ひな形がありません: ${String(id)}`);
  return loadTemplateDir(path.join(dir, id));
}

/** フォルダの .html / .css / .js を、プロジェクトのファイルの形（パス → 中身、パスの順）で読む。フォルダは1段まで */
export function loadTemplateDir(dir: string): ProjectFiles {
  const files: ProjectFiles = {};
  collect(dir, "", files);
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}

// ========== 作り方の道すじ（guide.yaml） ==========

const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

const guidePartSchema = z.object({
  /** 関数の名前（例 `addStaff`、`client.auth.signInWithPassword`） */
  name: z.string().min(1),
  /** どこの部品か（プロジェクトのファイルのパス、`supabase-js`、または保存先のメソッドなら `backend`） */
  from: z.string().min(1),
  /** 呼び方（渡すもの） */
  call: z.string().min(1),
  /** 返るもの */
  returns: z.string().min(1),
});

const guideStepSchema = z.object({
  id: idSchema,
  title: z.string().min(1),
  goal: z.string().min(1),
  hints: z.array(z.string().min(1)).min(1),
  parts: z.array(guidePartSchema),
  related: z.object({
    assignments: z.array(idSchema),
    lessons: z.array(idSchema),
  }),
  done_check: z.array(z.string().min(1)).min(1),
});

const projectGuideSchema = z.object({
  title: z.string().min(1),
  intro: z.string().min(1),
  steps: z.array(guideStepSchema).min(1),
});

export type ProjectGuide = z.infer<typeof projectGuideSchema>;
export type ProjectGuideStep = z.infer<typeof guideStepSchema>;

export class ProjectGuideError extends Error {
  constructor(
    public filePath: string,
    message: string,
  ) {
    super(`${filePath}: ${message}`);
    this.name = "ProjectGuideError";
  }
}

/** ひな形の作り方の道すじを読む。道すじの無いひな形（empty）は null。形が違えば ProjectGuideError */
export function loadProjectGuide(id: TemplateId, dir: string = templatesDir()): ProjectGuide | null {
  if (!TEMPLATE_IDS.includes(id)) throw new Error(`ひな形がありません: ${String(id)}`);
  const filePath = path.join(dir, id, "guide.yaml");
  if (!fs.existsSync(filePath)) return null;
  let data: unknown;
  try {
    data = parse(fs.readFileSync(filePath, "utf8"));
  } catch (e) {
    throw new ProjectGuideError(filePath, `YAML を読めません（${(e as Error).message}）`);
  }
  const result = projectGuideSchema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ProjectGuideError(filePath, `${issue.path.join(".")}: ${issue.message}`);
  }
  return result.data;
}

/** ヒントに書いてよいコードブロック（``` で囲んだ部分）の行数の上限。完成形のコードを書かないため */
export const GUIDE_MAX_CODE_LINES = 2;

/** ``` で囲んだ部分ごとの行数 */
function codeBlockLineCounts(text: string): number[] {
  const counts: number[] = [];
  const re = /```[^\n]*\n([\s\S]*?)```/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    counts.push(m[1].replace(/\n$/, "").split("\n").length);
  }
  return counts;
}

/** 部品のファイルが、その名前を export しているか */
function exportsName(source: string, name: string): boolean {
  return new RegExp(`export\\s+(async\\s+)?(function|const|class)\\s+${name}\\b`).test(source);
}

/**
 * 道すじの中身を確かめ、問題を並べる（無ければ空の配列）。
 * ステップの id が重ならない・関係する課題と解説が存在する・ヒントのコードは短い・部品の関数が本当にある。
 */
export function checkProjectGuide(
  label: string,
  guide: ProjectGuide,
  known: { assignmentIds: Set<string>; lessonIds: Set<string>; files: ProjectFiles },
): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const step of guide.steps) {
    const where = `${label} のステップ ${step.id}`;
    if (seen.has(step.id)) errors.push(`${where}: id が重なっています`);
    seen.add(step.id);
    for (const a of step.related.assignments) {
      if (!known.assignmentIds.has(a)) errors.push(`${where}: 課題 ${a} がありません`);
    }
    for (const l of step.related.lessons) {
      if (!known.lessonIds.has(l)) errors.push(`${where}: 解説 ${l} がありません`);
    }
    for (const hint of step.hints) {
      if (codeBlockLineCounts(hint).some((n) => n > GUIDE_MAX_CODE_LINES)) {
        errors.push(`${where}: ヒントのコードは ${GUIDE_MAX_CODE_LINES} 行までです`);
      }
    }
    for (const part of step.parts) {
      // supabase-js（ネットの部品）と backend（保存先のメソッド）は、ファイルの export では確かめない
      if (part.from === "supabase-js" || part.from === "backend") continue;
      const source = known.files[part.from];
      if (source === undefined) errors.push(`${where}: 部品のファイル ${part.from} がありません`);
      else if (!part.name.includes(".") && !exportsName(source, part.name)) {
        errors.push(`${where}: ${part.from} に ${part.name} がありません`);
      }
    }
  }
  return errors;
}
