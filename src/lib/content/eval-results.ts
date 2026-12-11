/**
 * 考察の AI 採点の、課題ごとの一致率の記録（content/mistakes/_eval-results.json）。
 * grading:eval が書き、mistakes:stats が読む。
 * 保存庫の読みこみ（loadAllMistakeBanks）は .yaml だけを読むので、このファイルは読まない。
 *
 * 数え方の注意:
 * - 課題ごとの数には、候補 1 件（答えが候補にある）の violated の例も入る。grading:eval の「全体の一致率」はそれを外すので、
 *   同じ回でも、ここの一致率のほうが高く出ることがある。
 * - 測るたびに、その課題の記録は置きかわる。--limit で少なく測ると、前の多い記録も少ない件数で上書きされる（件数は total で見る）。
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { todayInTokyo } from "../dates";

export const EVAL_RESULTS_FILE = "_eval-results.json";

export interface EvalResult {
  matched: number;
  total: number;
  /** 測った日時（ISO） */
  measuredAt: string;
}

export type EvalResults = Record<string, EvalResult>;

const resultSchema = z
  .object({
    matched: z.number().int().min(0),
    total: z.number().int().min(1),
    measuredAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), "日時の形ではありません"),
  })
  .strict()
  .refine((r) => r.matched <= r.total, "matched が total より大きい");

const fileSchema = z.record(z.string().min(1), resultSchema);

export function defaultEvalResultsPath(): string {
  return path.join(process.cwd(), "content/mistakes", EVAL_RESULTS_FILE);
}

/** JSON の文字列を読んで確かめる。形が違えば Error を投げる。 */
export function parseEvalResults(text: string): EvalResults {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`JSON を読めません（${(e as Error).message}）`);
  }
  const result = fileSchema.safeParse(data);
  if (!result.success) {
    const detail = result.error.issues.map((i) => `${i.path.join(".") || "(全体)"}: ${i.message}`).join(" / ");
    throw new Error(`形式が正しくありません（${detail}）`);
  }
  return result.data;
}

/** ファイルを読む。無ければ空。壊れていれば Error を投げる（メッセージにファイルの場所を入れる）。 */
export function readEvalResults(filePath: string = defaultEvalResultsPath()): EvalResults {
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
  try {
    return parseEvalResults(text);
  } catch (e) {
    throw new Error(`${filePath}: ${(e as Error).message}`);
  }
}

/**
 * 前の記録に、今回測った課題だけを上書きして足す。今回測っていない課題は前のまま残す。
 * total が 0 の課題（全部 unavailable だったなど）は上書きしない。キーは課題 id の順に並べる。
 */
export function mergeEvalResults(
  existing: EvalResults,
  measured: Iterable<[string, { matched: number; total: number }]>,
  measuredAt: string,
): EvalResults {
  const merged: EvalResults = { ...existing };
  for (const [id, t] of measured) {
    if (t.total <= 0) continue;
    merged[id] = { matched: t.matched, total: t.total, measuredAt };
  }
  const out: EvalResults = {};
  for (const id of Object.keys(merged).sort()) out[id] = merged[id];
  return out;
}

/** ファイルに書く文字列（2 文字の字下げ、最後に改行） */
export function serializeEvalResults(results: EvalResults): string {
  return `${JSON.stringify(results, null, 2)}\n`;
}

/** mistakes:stats の「一致率」の欄。例「95%（19/20, 12/11）」。日付は日本時間。記録が無ければ「未測定」。 */
export function formatAgreement(result: EvalResult | undefined): string {
  if (!result || result.total <= 0) return "未測定";
  const pct = Math.round((result.matched / result.total) * 100);
  const [, m, d] = todayInTokyo(new Date(result.measuredAt)).split("-").map(Number);
  return `${pct}%（${result.matched}/${result.total}, ${m}/${d}）`;
}
