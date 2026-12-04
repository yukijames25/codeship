import path from "node:path";
import { isSlipKey, type InjectedMistake } from "./inject";
import { SAME_SHELL_MESSAGE, SAME_TURN_MESSAGE } from "./same-turn";
import { transcriptItems, type ToolCall, type TranscriptItem } from "./learner/transcript";
import type { CommandRecord } from "./state";

// supervisor のための機械の印。判断は supervisor がする。教材の中身は知らない。

export interface NoticeSuspicion {
  assignmentId: string;
  key: string;
  by: "edit" | "write" | "text";
}

const MIN_TEXT_LEN = 4;

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** `sim run <id> <dir>` なら、その id と dir。sim が同じ回・同じシェル・ロックで断った run は、動いていないので入れない */
function simRun(call: ToolCall): { id: string; dir: string } | null {
  if (call.name !== "Bash" || call.denied) return null;
  if (call.result !== null && (call.result.includes(SAME_TURN_MESSAGE) || call.result.includes(SAME_SHELL_MESSAGE))) return null;
  const m = /^\s*sim\s+run\s+(\S+)\s+(\S+)/.exec(str(call.input.command));
  return m ? { id: m[1], dir: m[2] } : null;
}

function targetPath(call: ToolCall, workDir: string): string | null {
  const p = str(call.input.file_path);
  return p === "" ? null : path.resolve(workDir, p);
}

function lastNonEmptyLine(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  return lines.length ? lines[lines.length - 1] : "";
}

/**
 * 道具が入れたまちがいのあるファイルを、学習者が Read する前に、入れた行に触れたか。
 * 入れた run は、transcript の Bash のうち、結果が commands.jsonl の output の最後の行を含む最初のもの。
 */
export function noticeSuspicions(lines: string[], commands: CommandRecord[], workDir: string): NoticeSuspicion[] {
  const items = transcriptItems(lines);
  const out: NoticeSuspicion[] = [];
  const seen = new Set<string>();
  for (const rec of commands) {
    const injected = (rec.injected ?? []).filter((m) => m.to.trim() !== "");
    if (injected.length === 0 || rec.argv.length < 3) continue;
    const marker = lastNonEmptyLine(rec.output);
    if (marker === "") continue;
    const start = items.findIndex(
      (i) => i.kind === "tool" && i.call.name === "Bash" && i.call.result !== null && i.call.result.includes(marker),
    );
    if (start < 0) continue;
    const assignmentId = rec.argv[1];
    for (const m of injected) {
      const key = `${assignmentId}\n${m.key}`;
      if (seen.has(key)) continue;
      const by = touchedBeforeRead(items.slice(start + 1), assignmentId, path.resolve(workDir, rec.argv[2], m.file), m, workDir);
      if (by) {
        seen.add(key);
        out.push({ assignmentId, key: m.key, by });
      }
    }
  }
  return out;
}

function touchedBeforeRead(
  after: TranscriptItem[],
  assignmentId: string,
  file: string,
  m: InjectedMistake,
  workDir: string,
): NoticeSuspicion["by"] | null {
  const to = m.to.trim();
  for (const item of after) {
    if (item.kind === "text") {
      if (isSlipKey(m.key) && to.length >= MIN_TEXT_LEN && item.text.includes(to)) return "text";
      continue;
    }
    const call = item.call;
    const run = simRun(call);
    if (run && run.id === assignmentId) return null;
    if (call.denied || targetPath(call, workDir) !== file) continue;
    if (call.name === "Read") return null;
    if (call.name === "Edit" && str(call.input.old_string).includes(to)) return "edit";
    if (call.name === "Write" && !str(call.input.content).includes(to)) return "write";
  }
  return null;
}

/** その課題の最初の sim run より前に、reflection.txt に中身を書いた課題 id（出た順、重ねない） */
export function reflectionsBeforeRun(lines: string[], workDir: string): string[] {
  const items = transcriptItems(lines);
  const firstRun = new Map<string, { index: number; id: string }>();
  items.forEach((item, index) => {
    if (item.kind !== "tool") return;
    const run = simRun(item.call);
    if (!run) return;
    const dir = path.resolve(workDir, run.dir);
    if (!firstRun.has(dir)) firstRun.set(dir, { index, id: run.id });
  });
  const out: string[] = [];
  items.forEach((item, index) => {
    if (item.kind !== "tool" || item.call.denied) return;
    const { call } = item;
    const file = targetPath(call, workDir);
    if (file === null || path.basename(file) !== "reflection.txt") return;
    const body = call.name === "Write" ? str(call.input.content) : call.name === "Edit" ? str(call.input.new_string) : "";
    if (body.trim() === "") return;
    const dir = path.dirname(file);
    const run = firstRun.get(dir);
    if (run && run.index < index) return;
    const id = run?.id ?? path.basename(dir);
    if (!out.includes(id)) out.push(id);
  });
  return out;
}
