import { expect, test } from "@playwright/test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readSolution } from "../helpers/solutions";

/**
 * 本物の sim と同じ道（npm run sim → tsx）で動かす。Playwright の変換では、evaluate に渡す関数に
 * tsx（esbuild）が足す __name などが入らないので、ここでしか見えない壊れ方がある（r4 F1）。
 */
test("tsx で動かした sim run にも「■ 操作の結果」が出て、commands.jsonl に操作のエラーは無い", async () => {
  test.setTimeout(90_000);
  const fx = readSolution("html-03-form");
  expect(fx).not.toBeNull();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sim-cli-"));
  try {
    const work = path.join(root, "work");
    const dir = path.join(work, "form");
    const stateDir = path.join(root, "state");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "html"), fx!.html);
    fs.writeFileSync(path.join(dir, "css"), fx!.css);
    fs.writeFileSync(path.join(dir, "js"), fx!.js);
    // 手で使うとき（persona なし）。学習者向けの関所やまちがいの注入は通らない
    const env: NodeJS.ProcessEnv = { ...process.env, SIM_STATE_DIR: stateDir, INIT_CWD: work };
    for (const k of Object.keys(env)) if (k.startsWith("SIM_") && k !== "SIM_STATE_DIR") delete env[k];
    const r = spawnSync("npm", ["--prefix", process.cwd(), "run", "--silent", "sim", "--", "run", "html-03-form", "form"], {
      cwd: work,
      env,
      encoding: "utf8",
      timeout: 80_000,
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("■ 操作の結果");
    expect(r.stdout).toContain('入力欄（id="price"）');
    const records = fs
      .readFileSync(path.join(stateDir, "commands.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { operateError?: string });
    expect(records.at(-1)!.operateError).toBeUndefined();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
