import { expect, test } from "@playwright/test";
import { setupRunnerPage } from "../helpers/browser-runner";
import { baselineCases, readBaseline, recordFor } from "../helpers/grading-baseline";

const cases = baselineCases();
const assignmentIds = [...new Set(cases.map((c) => c.assignment.id))];

test("基準線に 1〜2週目の全件がある（多くも少なくもない）", () => {
  expect(Object.keys(readBaseline()).sort()).toEqual(cases.map((c) => c.key).sort());
});

// 課題ごとに1テスト（並列に流すため）
for (const id of assignmentIds) {
  test(`${id}: 採点が基準線と同じ`, async ({ page }) => {
    test.setTimeout(120_000);
    await setupRunnerPage(page);
    for (const c of cases.filter((c) => c.assignment.id === id)) {
      expect(await recordFor(page, c), c.key).toEqual(readBaseline()[c.key]);
    }
  });
}
