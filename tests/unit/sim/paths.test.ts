import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SimDeps } from "../../../scripts/sim/app";
import { resolveLearnerDir } from "../../../scripts/sim/paths";

// /tmp/x/work に相当する一時フォルダ（並列実行でぶつからないよう mkdtemp）
let root: string;
let work: string;
let deps: SimDeps;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sim-paths-"));
  work = path.join(root, "work");
  fs.mkdirSync(work);
  fs.mkdirSync(path.join(root, "outside"));
  fs.symlinkSync(path.join(root, "outside"), path.join(work, "link"));
  fs.symlinkSync(path.join(root, "missing"), path.join(work, "dangling"));
  deps = {
    content: { lessons: [], assignments: [], course: [] },
    stateDir: path.join(root, "state"),
    callerCwd: work,
    workDir: work,
    now: () => new Date(),
    withRunner: () => Promise.reject(new Error("unused")),
  };
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const refusal = (arg: string) => ({
  ok: false,
  message: `「${arg}」は使えません。作業用のフォルダの中のフォルダを指定してください`,
});

describe("resolveLearnerDir", () => {
  it("作業用のフォルダの中のフォルダは使える（まだ無くてもよい）", () => {
    expect(resolveLearnerDir("a1", deps)).toEqual({ ok: true, dir: path.join(fs.realpathSync(work), "a1") });
    expect(resolveLearnerDir("a1/b", deps)).toMatchObject({ ok: true });
  });

  it("外へ出る相対パスは断る", () => {
    expect(resolveLearnerDir("../..", deps)).toEqual(refusal("../.."));
    expect(resolveLearnerDir("../outside", deps)).toEqual(refusal("../outside"));
    expect(resolveLearnerDir("a1/../../outside", deps)).toEqual(refusal("a1/../../outside"));
  });

  it("作業用のフォルダそのものは断る", () => {
    expect(resolveLearnerDir(".", deps)).toEqual(refusal("."));
  });

  it("リポジトリの中を指す絶対パスは断る", () => {
    expect(resolveLearnerDir("/home/user/codeship/tests", deps)).toEqual(refusal("/home/user/codeship/tests"));
  });

  it("外を指すシンボリックリンクは断る（その下のまだ無いフォルダも）", () => {
    expect(resolveLearnerDir("link", deps)).toEqual(refusal("link"));
    expect(resolveLearnerDir("link/new", deps)).toEqual(refusal("link/new"));
    expect(resolveLearnerDir("dangling", deps)).toEqual(refusal("dangling"));
    expect(resolveLearnerDir("dangling/new", deps)).toEqual(refusal("dangling/new"));
  });

  it("workDir が null なら制限しない（手で使うとき）", () => {
    const r = resolveLearnerDir("../outside", { ...deps, workDir: null });
    expect(r).toEqual({ ok: true, dir: path.join(root, "outside") });
  });
});
