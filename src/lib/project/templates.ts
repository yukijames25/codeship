import fs from "node:fs";
import path from "node:path";

// Task 2 の src/lib/project/files.ts の ProjectFiles と同じ形（パス → 中身）
type ProjectFiles = Record<string, string>;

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
  const files: ProjectFiles = {};
  collect(path.join(dir, id), "", files);
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}
