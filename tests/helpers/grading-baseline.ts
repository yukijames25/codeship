import type { Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadAllAssignments } from "../../src/lib/content/load";
import { loadAllMistakeBanks } from "../../src/lib/content/mistake";
import type { Assignment } from "../../src/lib/content/schema";
import type { CheckStatus } from "../../src/lib/grading/checks";
import { gradeSubmission } from "../../src/lib/grading/grade";
import { probesFor } from "../../src/lib/grading/probes";
import { runFiles } from "./browser-runner";
import { normalizeBodyText, readSolution } from "./solutions";

/** 基準線に入れる課題の最後の日（1〜2週目） */
export const BASELINE_MAX_DAY = 10;
export const BASELINE_PATH = join(process.cwd(), "tests", "fixtures", "grading-baseline.json");

export interface BaselineCase {
  key: string;
  assignment: Assignment;
  files: { html: string; css: string; js: string };
  reflection: string;
}

export interface BaselineRecord {
  score: number;
  status: "graded" | "partial";
  judgments: Record<string, { status: CheckStatus; note?: string }>;
  /** sha256(JSON.stringify({ logs, errors, bodyText: normalizeBodyText(bodyText), timedOut, dom })) の先頭16文字 */
  run: string;
}

/** day <= 10 の課題の模範解答と保存庫の全件。key の順 */
export function baselineCases(): BaselineCase[] {
  const assignments = loadAllAssignments().filter((a) => a.day <= BASELINE_MAX_DAY);
  const byId = new Map(assignments.map((a) => [a.id, a]));
  const cases: BaselineCase[] = [];
  for (const a of assignments) {
    const fx = readSolution(a.id);
    if (!fx) throw new Error(`tests/fixtures/solutions/${a.id}.json がありません`);
    cases.push({
      key: `${a.id}/solution`,
      assignment: a,
      files: { html: fx.html, css: fx.css, js: fx.js },
      reflection: fx.reflection,
    });
  }
  for (const bank of loadAllMistakeBanks()) {
    const a = byId.get(bank.assignmentId);
    if (!a) continue;
    for (const e of bank.entries) {
      cases.push({
        key: `${a.id}/${e.id}`,
        assignment: a,
        files: { html: e.html, css: e.css, js: e.js },
        reflection: e.reflection,
      });
    }
  }
  return cases.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
}

export async function recordFor(page: Page, c: BaselineCase): Promise<BaselineRecord> {
  const run = await runFiles(page, c.files, probesFor(c.assignment), c.assignment.runSteps ?? null);
  const result = gradeSubmission(c.assignment, { ...c.files, reflection: c.reflection, run });
  const judgments: BaselineRecord["judgments"] = {};
  for (const j of result.judgments) {
    judgments[j.criterionId] = j.note === undefined ? { status: j.status } : { status: j.status, note: j.note };
  }
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        logs: run.logs,
        errors: run.errors,
        bodyText: normalizeBodyText(run.bodyText),
        timedOut: run.timedOut,
        dom: run.dom,
      }),
    )
    .digest("hex")
    .slice(0, 16);
  return { score: result.score, status: result.status, judgments, run: digest };
}

export function readBaseline(): Record<string, BaselineRecord> {
  return JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Record<string, BaselineRecord>;
}
