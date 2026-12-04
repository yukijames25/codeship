import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSimContent } from "./content";
import { buildSyllabus, checkOffSyllabus, type Constructs } from "./syllabus";

// 学習者（AI）が見られる sim 命令には入れない。supervisor だけが使う。

function formatConstructs(c: Constructs): string {
  const line = (label: string, list: string[]) => `${label} (${list.length}): ${list.join(", ")}`;
  return [line("tags", c.tags), line("cssProps", c.cssProps), line("js", c.js)].join("\n");
}

export function run(argv: string[], root: string = process.cwd()): { output: string; exitCode: number } {
  const content = loadSimContent(root);
  const syllabus = buildSyllabus(content);
  if (argv[0] === "--solutions") {
    const dir = path.join(root, "tests/fixtures/solutions");
    const lines: string[] = [];
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
      const id = file.slice(0, -".json".length);
      if (!syllabus.has(id)) {
        lines.push(`${id}: 教材に無い課題 id です`);
        continue;
      }
      const sol = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as Record<string, string>;
      const r = checkOffSyllabus(syllabus, id, { html: sol.html ?? "", css: sol.css ?? "", js: sol.js ?? "" });
      const parts = [
        r.tags.length ? `tags: ${r.tags.join(", ")}` : "",
        r.cssProps.length ? `cssProps: ${r.cssProps.join(", ")}` : "",
        r.js.length ? `js: ${r.js.join(", ")}` : "",
        r.unparsed.length ? `unparsed: ${r.unparsed.join(", ")}` : "",
      ].filter((p) => p !== "");
      lines.push(parts.length ? `${id}: ${parts.join(" / ")}` : `${id}: ok`);
    }
    return { output: `${lines.join("\n")}\n`, exitCode: 0 };
  }
  const id = argv[0];
  const found = id === undefined ? undefined : syllabus.get(id);
  if (!found) {
    return { output: `使い方: npm run sim:syllabus -- <解説か課題の id> | --solutions\n`, exitCode: 2 };
  }
  return { output: `${formatConstructs(found)}\n`, exitCode: 0 };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const { output, exitCode } = run(process.argv.slice(2));
  process.stdout.write(output);
  process.exitCode = exitCode;
}
