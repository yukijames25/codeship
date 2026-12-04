import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import type { TryFiles } from "../../src/lib/content/try-block";
import type { Assignment } from "../../src/lib/content/schema";
import type { RunResult } from "../../src/lib/runner/srcdoc";
import { runForSim, withSimBrowser, readLearnerFiles } from "./browser";
import { loadSimContent } from "./content";
import { REPO_ROOT } from "./paths";

// supervisor だけが使う。学習者のコードが Chromium でどう見えるかを、採点とは別に確かめる。

export interface RenderArgs {
  dir: string;
  out: string;
  assignmentId: string | null;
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
): Promise<RunResult> {
  await page.addStyleTag({
    content: `#box{width:${RESULT_PANE.width}px;height:${RESULT_PANE.height}px;overflow:hidden;background:#fff}
#box>iframe{display:block;width:100%;height:100%;border:0}`,
  });
  const r = await runForSim(page, files, assignment);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.locator("#box").screenshot({ path: out });
  return r;
}

/** <dir> <out.png> [assignmentId]。相対パスは cwd から解く。使い方が違えば文を返す。 */
export function parseRenderArgs(argv: string[], cwd: string): RenderArgs | string {
  if (argv.length < 2 || argv.length > 3) return "使い方: npm run sim:render -- <フォルダ> <出力.png> [課題の名前]";
  if (!argv[1].toLowerCase().endsWith(".png")) return `出力は .png にしてください: ${argv[1]}`;
  return { dir: path.resolve(cwd, argv[0]), out: path.resolve(cwd, argv[1]), assignmentId: argv[2] ?? null };
}

async function main(argv: string[]): Promise<number> {
  const args = parseRenderArgs(argv, process.env.INIT_CWD || process.cwd());
  if (typeof args === "string") {
    process.stderr.write(args + "\n");
    return 2;
  }
  const content = loadSimContent(REPO_ROOT);
  const assignment = args.assignmentId ? (content.assignments.find((a) => a.id === args.assignmentId) ?? null) : null;
  if (args.assignmentId && !assignment) {
    process.stderr.write(`課題「${args.assignmentId}」がありません\n`);
    return 1;
  }
  const files = readLearnerFiles(args.dir);
  const result = await withSimBrowser((_run, page) =>
    screenshotRun(page, { html: files.html, css: files.css, js: files.js }, assignment, args.out),
  );
  process.stdout.write(
    [
      `screenshot: ${args.out}`,
      `--- page text ---\n${result.bodyText}`,
      `--- console.log ---\n${result.logs.join("\n")}`,
      `--- errors ---\n${result.errors.join("\n")}${result.timedOut ? "\n(タイムアウト)" : ""}`,
    ].join("\n") + "\n",
  );
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main(process.argv.slice(2)).then(
    (code) => void (process.exitCode = code),
    (e: unknown) => {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      process.exitCode = 1;
    },
  );
}
