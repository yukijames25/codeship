import fs from "node:fs";
import path from "node:path";
import type { SimDeps } from "./app";

/** このリポジトリの一番上（scripts/sim/ の2つ上） */
export const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

/** 存在する一番近い祖先を realpath し、まだ無い残りをつなげる。壊れたリンクなどで解けなければ null。 */
function realpathOfNearestAncestor(abs: string): string | null {
  const rest: string[] = [];
  let cur = abs;
  for (;;) {
    let exists = true;
    try {
      fs.lstatSync(cur);
    } catch {
      exists = false;
    }
    if (exists) {
      try {
        return path.join(fs.realpathSync(cur), ...rest.reverse());
      } catch {
        return null; // 行き先の無いシンボリックリンクなど
      }
    }
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    rest.push(path.basename(cur));
    cur = parent;
  }
}

/**
 * 学習者が渡したフォルダを callerCwd から解決する。
 * workDir があるときは、その中（そのものは不可）でなければ断る。外に出ると模範解答が見えてしまうため。
 */
export function resolveLearnerDir(
  arg: string,
  deps: Pick<SimDeps, "callerCwd" | "workDir">,
): { ok: true; dir: string } | { ok: false; message: string } {
  const abs = path.resolve(deps.callerCwd, arg);
  if (deps.workDir === null) return { ok: true, dir: abs };
  const refused = { ok: false as const, message: `「${arg}」は使えません。作業用のフォルダの中のフォルダを指定してください` };
  const real = realpathOfNearestAncestor(abs);
  let work: string;
  try {
    work = fs.realpathSync(deps.workDir);
  } catch {
    return refused;
  }
  if (real === null || real === work || !real.startsWith(work + path.sep)) return refused;
  return { ok: true, dir: real };
}
