import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

// 答えのアプリ（templates/shift-app-answer/）は、メンターにだけ見せる。
// src/ の中で読んでよいのは、役割を確かめる src/app/mentor/ の下だけ（あとで確かめないページが足されるのを防ぐ）。
const root = process.cwd();

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

describe("答えのアプリの名前が出てくる場所", () => {
  test("src/ では src/app/mentor/ の下だけ。ほかは next.config.ts だけ", () => {
    const hits = walk(path.join(root, "src"))
      .filter((f) => fs.readFileSync(f, "utf8").includes("shift-app-answer"))
      .map((f) => path.relative(root, f).split(path.sep).join("/"));
    expect(hits.length).toBeGreaterThan(0);
    for (const f of hits) expect(f, f).toMatch(/^src\/app\/mentor\//);
    expect(fs.readFileSync(path.join(root, "next.config.ts"), "utf8")).toContain("shift-app-answer");
  });

  test("next.config.ts は、答えをメンターの作例のルートにだけ入れる（/* には入れない）", async () => {
    const { default: config } = await import("../../next.config");
    const includes = config.outputFileTracingIncludes ?? {};
    for (const [route, globs] of Object.entries(includes)) {
      const hasAnswer = globs.some((g) => g.includes("shift-app-answer"));
      expect(hasAnswer, route).toBe(route.startsWith("/mentor/examples"));
    }
    expect(includes["/mentor/examples/**"]).toEqual(["./templates/shift-app-answer/**/*"]);
  });
});
