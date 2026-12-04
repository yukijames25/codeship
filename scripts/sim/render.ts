import fs from "node:fs";
import path from "node:path";
import { withSimBrowser, readLearnerFiles } from "./browser";
import { loadSimContent } from "./content";
import { REPO_ROOT } from "./paths";

// supervisor だけが使う。学習者のコードが Chromium でどう見えるかを、採点とは別に確かめる。

export interface RenderArgs {
  dir: string;
  out: string;
  assignmentId: string | null;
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
  const result = await withSimBrowser(async (run, page) => {
    const r = await run(files, assignment);
    fs.mkdirSync(path.dirname(args.out), { recursive: true });
    await page.screenshot({ path: args.out });
    return r;
  });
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
