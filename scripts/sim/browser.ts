import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import type { TryFiles } from "../../src/lib/content/try-block";
import type { Assignment } from "../../src/lib/content/schema";
import { probesFor } from "../../src/lib/grading/probes";
import type { RunResult } from "../../src/lib/runner/srcdoc";
import { runFiles, setupRunnerPage } from "../../tests/helpers/browser-runner";
import { SimUserError, type SimRun } from "./app";
import { operateAfter } from "./operate";

/**
 * sim で学習者のコードを動かす、ただ1つの場所。課題があれば本番の提出と同じ probes で dom も集める
 * （課題画面と同じ採点になるように）。解説の例（try）は課題なし。
 * 課題の台本（runSteps）は、提出（steps: true）のときだけ動かす。課題画面の「実行」ボタンと同じく、
 * sim run では動かさない（spec §5.1.1）。
 */
export function runForSim(
  page: Page,
  files: TryFiles,
  assignment: Assignment | null,
  o?: { steps?: boolean },
): Promise<RunResult> {
  const steps = o?.steps ? (assignment?.runSteps ?? null) : null;
  return runFiles(page, files, assignment ? probesFor(assignment) : null, steps);
}

/**
 * 課題画面の「実行結果」の欄の中（iframe）の大きさ。workspace.tsx の欄は h-64（256px）・border-4 で、
 * ページ（max-w-wide = 80rem、左右の余白 2rem）を gap-8 で2列に分けた片方。広い画面での最大の幅:
 * (1280 - 64 - 32) / 2 - 8 = 584、高さ 256 - 8 = 248。
 */
export const RESULT_PANE = { width: 584, height: 248 } as const;

/** 実行結果の欄と同じ大きさの箱で動かし、iframe 全体（欄の中身）を撮る */
export async function screenshotRun(
  page: Page,
  files: TryFiles,
  assignment: Assignment | null,
  out: string,
  o?: { steps?: boolean },
): Promise<RunResult> {
  await page.addStyleTag({
    content: `#box{width:${RESULT_PANE.width}px;height:${RESULT_PANE.height}px;overflow:hidden;background:#fff}
#box>iframe{display:block;width:100%;height:100%;border:0}`,
  });
  const r = await runForSim(page, files, assignment, o);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.locator("#box").screenshot({ path: out });
  return r;
}

/** headless の Chromium を開き、ランナーを読み込んだページで fn を動かす。終わったら必ず閉じる */
export async function withSimBrowser<T>(fn: (run: SimRun, page: Page) => Promise<T>): Promise<T> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await setupRunnerPage(page);
    return await fn((files, assignment, o) => {
      const f = { html: files.html, css: files.css, js: files.js };
      const graded = o?.screenshot
        ? screenshotRun(page, f, assignment, o.screenshot, { steps: o.steps })
        : runForSim(page, f, assignment, { steps: o?.steps });
      return o?.onOperations
        ? graded.then((r) => operateAfter(page, () => runForSim(page, f, null), r, o.onOperations!, o.onOperateError))
        : graded;
    }, page);
  } finally {
    await browser.close();
  }
}

function readOrEmpty(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw e;
  }
}

/**
 * 学習者のフォルダ（タブ = ファイル）を読む。そのまま読み、何も削らない。無いファイルは空のタブ。
 * フォルダが無ければ学習者向けのエラー。label は学習者が書いたフォルダの名前（メッセージ用）。
 */
export function readLearnerFiles(
  dir: string,
  label: string = dir,
): { html: string; css: string; js: string; reflection: string } {
  let isDir = false;
  try {
    isDir = fs.statSync(dir).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) throw new SimUserError(`フォルダ『${label}』が見つかりません`);
  return {
    html: readOrEmpty(path.join(dir, "html")),
    css: readOrEmpty(path.join(dir, "css")),
    js: readOrEmpty(path.join(dir, "js")),
    reflection: readOrEmpty(path.join(dir, "reflection.txt")),
  };
}
