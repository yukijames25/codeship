import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** globals.css は文字の大きさを5段階（sm・base・prose・lg・xl）だけにしている。ほかの段階のクラスは CSS が作られず効かない。 */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return /\.tsx?$/.test(name) ? [p] : [];
  });
}

describe("文字の大きさのクラス", () => {
  it("決めていない段階（text-xs・text-2xl など）を使っていない", () => {
    const hits = sourceFiles("src").flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) => (/\btext-(xs|[2-9]xl)\b/.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(hits).toEqual([]);
  });
});
