import path from "node:path";
import { loadTemplateDir } from "../../src/lib/project/templates";

/** メンター用の答え（templates/shift-app-answer/）のフォルダ */
export const SHIFT_ANSWER_DIR = path.join(process.cwd(), "templates/shift-app-answer");

/** メンター用の答えを、プロジェクトのファイルの形（パス → 中身）で読む。README などは入れない */
export function loadShiftAnswer(): Record<string, string> {
  return loadTemplateDir(SHIFT_ANSWER_DIR);
}
