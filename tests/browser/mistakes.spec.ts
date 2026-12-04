import { expect, test } from "@playwright/test";
import { loadAllAssignments } from "../../src/lib/content/load";
import { compareLabels, loadAllMistakeBanks } from "../../src/lib/content/mistake";
import { gradeSubmission } from "../../src/lib/grading/grade";
import { runFiles, setupRunnerPage } from "../helpers/browser-runner";

const assignments = loadAllAssignments();
const banks = loadAllMistakeBanks();

// 終わらないコードでも20秒で失敗にして、全体を止めない
test.setTimeout(20_000);

for (const bank of banks) {
  const assignment = assignments.find((a) => a.id === bank.assignmentId);
  for (const entry of bank.entries) {
    test(`${bank.assignmentId}/${entry.id} (${entry.type})`, async ({ page }) => {
      expect(assignment, `課題 ${bank.assignmentId} がありません`).toBeDefined();
      if (!assignment) return;
      await setupRunnerPage(page);
      const run = await runFiles(page, { html: entry.html, css: entry.css, js: entry.js });
      const result = gradeSubmission(assignment, {
        html: entry.html,
        css: entry.css,
        js: entry.js,
        reflection: entry.reflection,
        run,
      });
      const { ok, missing, unexpected } = compareLabels(assignment, entry, result);
      expect(ok, JSON.stringify({ missing, unexpected, logs: run.logs, errors: run.errors })).toBe(true);
    });
  }
}
