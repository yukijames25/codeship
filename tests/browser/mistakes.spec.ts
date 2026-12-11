import { expect, test } from "@playwright/test";
import { loadAllAssignments, loadExtraAssignments } from "../../src/lib/content/load";
import { compareLabels, loadAllMistakeBanks } from "../../src/lib/content/mistake";
import { gradeSubmission } from "../../src/lib/grading/grade";
import { probesFor } from "../../src/lib/grading/probes";
import { runFiles, setupRunnerPage } from "../helpers/browser-runner";

// 発展課題の保存庫も確かめる
const assignments = [...loadAllAssignments(), ...loadExtraAssignments()];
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
      const run = await runFiles(
        page,
        { html: entry.html, css: entry.css, js: entry.js },
        probesFor(assignment),
        assignment.runSteps ?? null,
      );
      // 終わらないループもループ上限で止まるので、時間切れになるエントリはない。
      // 時間切れなら遅い環境のせいで、ラベルの不一致ではない。
      expect(run.timedOut, `実行が時間切れになりました（logs: ${JSON.stringify(run.logs)}）`).toBe(false);
      const result = gradeSubmission(assignment, {
        html: entry.html,
        css: entry.css,
        js: entry.js,
        reflection: entry.reflection,
        run,
      });
      const { ok, missing, unexpected } = compareLabels(assignment, entry, result);
      expect(ok, JSON.stringify({ missing, unexpected, logs: run.logs, errors: run.errors, timedOut: run.timedOut, dom: run.dom })).toBe(true);
    });
  }
}
