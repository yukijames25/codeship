import { expect, test } from "@playwright/test";
import { readdirSync } from "node:fs";
import { loadAllAssignments, loadExtraAssignments } from "../../src/lib/content/load";
import { probesFor } from "../../src/lib/grading/probes";
import { runFiles, setupRunnerPage } from "../helpers/browser-runner";
import { normalizeBodyText, readSolution, SOLUTIONS_DIR } from "../helpers/solutions";

// 発展課題の模範解答も同じ場所に置く
const assignments = [...loadAllAssignments(), ...loadExtraAssignments()];

test("fixture と課題が1対1で対応する", () => {
  const ids = assignments.map((a) => a.id).sort();
  const fixtures = readdirSync(SOLUTIONS_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""))
    .sort();
  expect(fixtures).toEqual(ids);
});

for (const a of assignments) {
  test(`${a.id}: 模範解答を実行すると fixture の run と同じになる`, async ({ page }) => {
    const fx = readSolution(a.id);
    expect(fx, `tests/fixtures/solutions/${a.id}.json がありません`).not.toBeNull();
    if (!fx) return;

    await setupRunnerPage(page);
    const r = await runFiles(page, { html: fx.html, css: fx.css, js: fx.js }, probesFor(a), a.runSteps ?? null);

    expect(r.timedOut).toBe(false);
    expect(r.logs).toEqual(fx.run.logs);
    expect(r.errors).toEqual(fx.run.errors);
    expect(normalizeBodyText(r.bodyText)).toBe(normalizeBodyText(fx.run.bodyText));
    expect(r.dom).toEqual(fx.run.dom);
  });
}
