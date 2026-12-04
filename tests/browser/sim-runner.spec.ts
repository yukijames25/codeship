import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { loadSimContent } from "../../scripts/sim/content";
import { runForSim } from "../../scripts/sim/browser";
import { LOOP_LIMIT_ERROR } from "../../src/lib/runner/srcdoc";
import { setupRunnerPage } from "../helpers/browser-runner";

const files = (p: Partial<{ html: string; css: string; js: string }>) => ({ html: "", css: "", js: "", ...p });

test.beforeEach(async ({ page }) => {
  await setupRunnerPage(page);
});

test("console.log の出力が logs に入る", async ({ page }) => {
  const r = await runForSim(page, files({ js: "console.log(1+1)" }), null);
  expect(r.logs).toEqual(["2"]);
});

test("無限ループはループ上限で止まり、時間切れにはならない", async ({ page }) => {
  test.setTimeout(20_000);
  const r = await runForSim(page, files({ js: "while(true){}" }), null);
  expect(r.errors).toContain(LOOP_LIMIT_ERROR);
  expect(r.timedOut).toBe(false);
});

test("HTML の文字が bodyText に入る", async ({ page }) => {
  const r = await runForSim(page, files({ html: "<h1>見出し</h1>" }), null);
  expect(r.bodyText).toContain("見出し");
});

test("課題つきなら本番の提出と同じ probes で dom も集める。課題なしなら集めない", async ({ page }) => {
  const content = loadSimContent(fileURLToPath(new URL("../unit/sim/fixtures", import.meta.url)));
  const assignment = content.assignments.find((a) => a.id === "fx-01-heading")!;
  const withDom = await runForSim(page, files({ html: "<h1>a</h1>" }), assignment);
  expect(withDom.dom).toBeDefined();
  const withoutDom = await runForSim(page, files({ html: "<h1>a</h1>" }), null);
  expect(withoutDom.dom).toBeUndefined();
});
