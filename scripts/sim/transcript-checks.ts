import path from "node:path";
import { isSlipKey, type InjectedMistake } from "./inject";
import { SAME_SHELL_MESSAGE, SAME_TURN_MESSAGE } from "./same-turn";
import { transcriptItems, type ToolCall, type TranscriptItem } from "./learner/transcript";
import type { CommandRecord } from "./state";

// supervisor のための機械の印。判断は supervisor がする。教材の中身は知らない。

export interface NoticeSuspicion {
  assignmentId: string;
  key: string;
  by: "edit" | "write-symptom" | "text";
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
 * うっかりで変えた（足した・置きかえた）文字を囲むタグ（例 `<h1　>`、`<hl>`）。学習者は行全体より、この短い形で言う。
 * 消しただけ（`/`・`;` の抜けなど）か、タグの中でなければ null。
 */
function mistakeTag(m: InjectedMistake): string | null {
  const { from, to } = m;
  let p = 0;
  while (p < from.length && p < to.length && from[p] === to[p]) p++;
  let s = 0;
  while (s < from.length - p && s < to.length - p && from[from.length - 1 - s] === to[to.length - 1 - s]) s++;
  const end = to.length - s;
  if (end <= p) return null;
  const open = to.lastIndexOf("<", p);
  const close = to.indexOf(">", end - 1);
  if (open < 0 || close < 0) return null;
  const tag = to.slice(open, close + 1);
  return tag.indexOf(">") === tag.length - 1 && tag.lastIndexOf("<") === 0 ? tag : null;
}

/** 文が「13行目」「5・13・26行目」のように、その行の番号を言っているか */
function mentionsLine(text: string, line: number): boolean {
  for (const m of text.matchAll(/((?:[0-9]+\s*[・、,]\s*)*[0-9]+)\s*行目/g)) {
    if (m[1].split(/[^0-9]+/).includes(String(line))) return true;
  }
  return false;
}

/** commands.jsonl の run の行に当たる、transcript の Bash の位置（after より後ろで、結果が output の最後の行を含む最初のもの）。無ければ -1 */
function findRun(items: TranscriptItem[], rec: CommandRecord, after: number): number {
  const marker = lastNonEmptyLine(rec.output);
  if (marker === "") return -1;
  return items.findIndex(
    (i, at) => at > after && i.kind === "tool" && i.call.name === "Bash" && i.call.result !== null && i.call.result.includes(marker),
  );
}

/** 道具が入れたまちがいのある run を、transcript の中で見つける（commands.jsonl の injected のある行ごと）。入れた run は、結果が output の最後の行を含む最初の Bash */
function injectingRuns(
  items: TranscriptItem[],
  commands: CommandRecord[],
  keep: (m: InjectedMistake) => boolean,
): { rec: CommandRecord; start: number; assignmentId: string; injected: InjectedMistake[] }[] {
  const out: { rec: CommandRecord; start: number; assignmentId: string; injected: InjectedMistake[] }[] = [];
  for (const rec of commands) {
    const injected = (rec.injected ?? []).filter(keep);
    if (injected.length === 0 || rec.argv.length < 3) continue;
    const start = findRun(items, rec, -1);
    if (start < 0) continue;
    out.push({ rec, start, assignmentId: rec.argv[1], injected });
  }
  return out;
}

/**
 * 道具が入れたまちがいのあるファイルを、学習者が Read する前に、入れた行に触れたか。
 * 入れた run は、transcript の Bash のうち、結果が commands.jsonl の output の最後の行を含む最初のもの。
 * 文（text）: うっかりの to（4文字以上）か、うっかりを囲むタグ（mistakeTag）か、入れた行の番号を言ったもの。
 * タグと行の番号は、入れた run からあとの道具の結果（出力）に出ていれば数えない（出力から知れる）。
 */
export function noticeSuspicions(lines: string[], commands: CommandRecord[], workDir: string): NoticeSuspicion[] {
  const items = transcriptItems(lines);
  const out: NoticeSuspicion[] = [];
  const seen = new Set<string>();
  for (const { rec, start, assignmentId, injected } of injectingRuns(items, commands, (m) => m.to.trim() !== "")) {
    const startItem = items[start];
    const runOutput = startItem.kind === "tool" ? (startItem.call.result ?? "") : "";
    for (const m of injected) {
      const key = `${assignmentId}\n${m.key}`;
      if (seen.has(key)) continue;
      const file = path.resolve(workDir, rec.argv[2], m.file);
      const by = touchedBeforeRead(items.slice(start + 1), runOutput, assignmentId, file, m, workDir, lastOwnWrite(items.slice(0, start), file, workDir));
      if (by) {
        seen.add(key);
        out.push({ assignmentId, key: m.key, by });
      }
    }
  }
  return out;
}

/**
 * その run より前の、学習者自身のファイルの中身。最後の Write に、あとの（断られていない・エラーでない）Edit を順に当てたもの
 * （old_string → new_string、最初の1か所）。中身が分からなければ（Write が無い・Edit が当たらない）null。
 */
function lastOwnWrite(before: TranscriptItem[], file: string, workDir: string): string | null {
  let content: string | null = null;
  for (const item of before) {
    if (item.kind !== "tool" || item.call.denied || item.call.isError || targetPath(item.call, workDir) !== file) continue;
    const { call } = item;
    if (call.name === "Write") content = str(call.input.content);
    else if (call.name === "Edit" && content !== null) {
      const old = str(call.input.old_string);
      const at: number = content.indexOf(old);
      if (old === "" || at < 0) content = null;
      else if (call.input.replace_all === true) content = content.split(old).join(str(call.input.new_string));
      else content = content.slice(0, at) + str(call.input.new_string) + content.slice(at + old.length);
    }
  }
  return content;
}

function touchedBeforeRead(
  after: TranscriptItem[],
  runOutput: string,
  assignmentId: string,
  file: string,
  m: InjectedMistake,
  workDir: string,
  ownWrite: string | null,
): NoticeSuspicion["by"] | null {
  const to = m.to.trim();
  const tag = isSlipKey(m.key) ? mistakeTag(m) : null;
  /** 入れた run からあとの、学習者が見た道具の結果 */
  let seen = runOutput;
  for (const item of after) {
    if (item.kind === "text") {
      if (isSlipKey(m.key) && to.length >= MIN_TEXT_LEN && item.text.includes(to)) return "text";
      if (tag !== null && item.text.includes(tag) && !seen.includes(tag)) return "text";
      if (mentionsLine(item.text, m.line) && !mentionsLine(seen, m.line)) return "text";
      continue;
    }
    const call = item.call;
    if (call.result !== null) seen += `\n${call.result}`;
    const run = simRun(call);
    if (run && run.id === assignmentId) return null;
    if (call.denied || targetPath(call, workDir) !== file) continue;
    if (call.name === "Read") return null;
    if (call.name === "Edit" && str(call.input.old_string).includes(to)) return "edit";
    // 盲点: run の前（まちがいを入れる前）の中身と同じ Write は、入れたまちがいも消すが、これは疑いにしない
    // （同じ中身は、まちがいがどこにあったかの情報を持たないため）。
    // 自分の前の Write と一字も違わない書き直しは、通知で知ったのではない。それ以外は run の出力から書き直した疑い（監督が確かめる）
    if (call.name === "Write" && !str(call.input.content).includes(to) && str(call.input.content) !== ownWrite) return "write-symptom";
  }
  return null;
}

/** 学習者が書くコードのファイル（html・css・js。拡張子付きも） */
function isCodeFile(file: string): boolean {
  return /^(html|css|js)$/.test(path.basename(file)) || /\.(html|css|js)$/.test(path.basename(file));
}

/**
 * 結果の前に reflection.txt に中身を書いた課題 id（出た順、重ねない）。
 * その課題のフォルダのコード（html・css・js）に最後に書いた（Write・Edit）あと、そのフォルダの sim run の結果がまだ出ていないときに書いた考察が印。
 * run の結果は、その run と同じ発言の中身には間に合わない（結果が出るのは次の発言から）。コードを一度も書いていなくても、結果がまだ無ければ印。
 * 拒まれた・エラーの Write・Edit は数えない。
 */
export function reflectionsBeforeResult(lines: string[], workDir: string): string[] {
  const items = transcriptItems(lines);
  const idByDir = new Map<string, string>();
  for (const item of items) {
    if (item.kind !== "tool") continue;
    const run = simRun(item.call);
    if (run) idByDir.set(path.resolve(workDir, run.dir), run.id);
  }
  /** コードを変えたあと、結果がまだ出ていない課題フォルダ。無ければ（まだ何も試していない）結果なし */
  const resolved = new Set<string>();
  /** 結果が出る予定（その発言のあとの次の発言から）の run の課題フォルダ */
  const queued = new Set<string>();
  const out: string[] = [];
  let currentMessage: string | null | undefined;
  for (const item of items) {
    if (item.kind !== "tool") continue;
    const { call } = item;
    if (call.messageId === null || call.messageId !== currentMessage) {
      for (const dir of queued) resolved.add(dir);
      queued.clear();
    }
    currentMessage = call.messageId;
    const run = simRun(call);
    if (run && call.result !== null) {
      queued.add(path.resolve(workDir, run.dir));
      continue;
    }
    if (call.denied || call.isError) continue;
    const file = targetPath(call, workDir);
    if (file === null || (call.name !== "Write" && call.name !== "Edit")) continue;
    const dir = path.dirname(file);
    if (isCodeFile(file)) {
      resolved.delete(dir);
      queued.delete(dir);
      continue;
    }
    if (path.basename(file) !== "reflection.txt") continue;
    const body = call.name === "Write" ? str(call.input.content) : str(call.input.new_string);
    if (body.trim() === "" || resolved.has(dir)) continue;
    const id = idByDir.get(dir) ?? path.basename(dir);
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * 入れたまちがいごとに、学習者がそのファイルを Read せずに直したもの（state が直したと見るものと突き合わせるのは呼ぶ側）。
 * 入れた run から、直したと分かった run（commands.jsonl の run の行の fixed にそのまちがいの key がある run）までの間に、
 * そのファイルの Read（断られた・エラーでない）が無ければ、読まずに書き直した。
 * fixed の無い古い記録（や、その run が transcript に見つからないとき）は、そのファイルへの最後の Write・Edit
 * （断られた・エラーでない）のあとの、同じ課題の最初の sim run を、直したと分かった run とみなす
 * （Write・Edit が無ければ入れた run のあとの最初の run。run が無ければ transcript の終わり）。
 * 直し方（Write・Edit・Bash）や中身は見ない。Bash の `cat` などで見たことは、読んだことに数えない（学習者が使えるのは Read だけ）。
 */
export function fixedWithoutRead(lines: string[], commands: CommandRecord[], workDir: string): { assignmentId: string; key: string }[] {
  const items = transcriptItems(lines);
  const out: { assignmentId: string; key: string }[] = [];
  const seen = new Set<string>();
  for (const { rec, start, assignmentId, injected } of injectingRuns(items, commands, () => true)) {
    const runAfter = (from: number) => {
      const i = items.findIndex((item, at) => at > from && item.kind === "tool" && simRun(item.call)?.id === assignmentId);
      return i < 0 ? items.length : i;
    };
    for (const m of injected) {
      const id = `${assignmentId}\n${m.key}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const file = path.resolve(workDir, rec.argv[2], m.file);
      // 直したと分かった run
      let end = -1;
      for (const other of commands) {
        if (other.argv[1] !== assignmentId || !other.fixed?.includes(m.key)) continue;
        end = findRun(items, other, start);
        if (end >= 0) break;
      }
      if (end < 0) {
        let lastEdit = -1;
        items.forEach((item, i) => {
          if (i <= start || item.kind !== "tool" || item.call.denied || item.call.isError) return;
          if ((item.call.name === "Write" || item.call.name === "Edit") && targetPath(item.call, workDir) === file) lastEdit = i;
        });
        end = runAfter(lastEdit < 0 ? start : lastEdit);
      }
      const read = items
        .slice(start + 1, end)
        .some((item) => item.kind === "tool" && item.call.name === "Read" && !item.call.denied && !item.call.isError && targetPath(item.call, workDir) === file);
      if (!read) out.push({ assignmentId, key: m.key });
    }
  }
  return out;
}
