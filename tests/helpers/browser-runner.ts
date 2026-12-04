import type { Page } from "@playwright/test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import type { DomProbes } from "../../src/lib/runner/dom";
import type { RunResult } from "../../src/lib/runner/srcdoc";
import type { RunStep } from "../../src/lib/runner/steps";

const ORIGIN = "http://codeship.test";

let bundlePromise: Promise<string> | null = null;

/** ランナーの IIFE バンドル（提出のときの実行の入口。runInIframe も入る）。ワーカーごとに1回だけ作る。 */
function getBundle(): Promise<string> {
  bundlePromise ??= build({
    entryPoints: [fileURLToPath(new URL("../../src/lib/runner/run-submission.ts", import.meta.url))],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "CodeshipRunner",
    platform: "browser",
  }).then((out) => out.outputFiles[0].text);
  return bundlePromise;
}

/** 親ページを用意し、ランナーのバンドルを読み込む。 */
export async function setupRunnerPage(page: Page): Promise<void> {
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><html><head><title>parent</title></head><body><div id=box></div></body></html>",
    }),
  );
  await page.goto(`${ORIGIN}/`);
  await page.addScriptTag({ content: await getBundle() });
}

/**
 * 提出のときと同じ実行（runForSubmission）で提出物を動かし、結果を返す。
 * probes を渡すと dom も集め、runSteps を渡すと台本どおりに操作してから結果を集める。
 */
export async function runFiles(
  page: Page,
  files: { html: string; css: string; js: string },
  probes: DomProbes | null = null,
  runSteps: RunStep[] | null = null,
): Promise<RunResult> {
  return await page.evaluate(
    async ({ f, probes, runSteps }) => {
      const box = document.getElementById("box")!;
      // @ts-expect-error バンドルが定義するグローバル
      return await window.CodeshipRunner.runForSubmission(box, f, { probes, runSteps }).result;
    },
    { f: files, probes, runSteps },
  );
}
