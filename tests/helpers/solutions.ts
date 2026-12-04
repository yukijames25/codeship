import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { RunResult } from "../../src/lib/runner/srcdoc";

export interface SolutionFixture {
  html: string;
  css: string;
  js: string;
  reflection: string;
  run: RunResult;
}

export const SOLUTIONS_DIR = join(process.cwd(), "tests", "fixtures", "solutions");

/** innerText の空白（ブロック間の改行など）を1つの空白にそろえ、前後を削る。 */
export const normalizeBodyText = (s: string): string => s.replace(/\s+/g, " ").trim();

export function solutionPath(id: string): string {
  return join(SOLUTIONS_DIR, `${id}.json`);
}

/** 無ければ null。あれば JSON を読む。 */
export function readSolution(id: string): SolutionFixture | null {
  const p = solutionPath(id);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as SolutionFixture) : null;
}
