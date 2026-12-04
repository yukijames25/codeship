import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadAllAssignments } from "../../src/lib/content/load";
import { normalizeBodyText, readSolution, SOLUTIONS_DIR } from "../helpers/solutions";

const ORIGIN = "http://codeship.test";
const assignments = loadAllAssignments();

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

    await page.route(`${ORIGIN}/**`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><html><head><title>parent</title></head><body><div id=box></div></body></html>",
      }),
    );
    await page.goto(`${ORIGIN}/`);
    const out = await build({
      entryPoints: [fileURLToPath(new URL("../../src/lib/runner/run-in-iframe.ts", import.meta.url))],
      bundle: true,
      write: false,
      format: "iife",
      globalName: "CodeshipRunner",
      platform: "browser",
    });
    await page.addScriptTag({ content: out.outputFiles[0].text });

    const r = await page.evaluate(async (files) => {
      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      return await window.CodeshipRunner.runInIframe(box, files).result;
    }, { html: fx.html, css: fx.css, js: fx.js });

    expect(r.timedOut).toBe(false);
    expect(r.logs).toEqual(fx.run.logs);
    expect(r.errors).toEqual(fx.run.errors);
    expect(normalizeBodyText(r.bodyText)).toBe(normalizeBodyText(fx.run.bodyText));
  });
}
