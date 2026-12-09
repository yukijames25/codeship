import fs from "node:fs";
import path from "node:path";

/** メンター用の答え（templates/shift-app-answer/）のフォルダ */
export const SHIFT_ANSWER_DIR = path.join(process.cwd(), "templates/shift-app-answer");

/** メンター用の答えを、プロジェクトのファイルの形（パス → 中身）で読む。README などは入れない */
export function loadShiftAnswer(): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (dir: string, prefix: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && prefix === "") walk(path.join(dir, entry.name), `${entry.name}/`);
      else if (entry.isFile() && /\.(html|css|js)$/.test(entry.name)) {
        files[`${prefix}${entry.name}`] = fs.readFileSync(path.join(dir, entry.name), "utf8");
      }
    }
  };
  walk(SHIFT_ANSWER_DIR, "");
  return files;
}
