// 考察の AI 採点の質とトークンを、間違い方の保存庫（content/mistakes）で測る（設計 2026-12-10 §13.2）。
//
//   npm run grading:eval -- --limit 30                 課題をまたいで 30 件（1〜60）
//   npm run grading:eval -- --assignment js-04-if      その課題だけ（既定 10 件。--limit で変えられる）
//   npm run grading:eval -- --limit 30 --delay 40      呼び出しの間を 40 秒（25 未満は受け付けない）
//
// キーは GROQ_EVAL_API_KEY だけを読む（GROQ_API_KEY は読まない）。Groq の枠は組織ごとなので、
// 本番の学習で使う組織のキーで測ると本番の 1 日の枠を食う。Yuki のテスト用の Groq の組織のキーを使う。
// キーが無ければ説明を出して exit 0。一致率が目標（90%）に届かなくても exit 0。
// 課題ごとの一致率は content/mistakes/_eval-results.json にも残す（測った課題だけ上書き。mistakes:stats が読む）。
//
// reflection-client.ts は `import "server-only"` を持つので、package.json では
// `tsx --conditions=react-server` で動かす（review:eval と同じ）。
// HTTPS のプロキシの内側では `NODE_USE_ENV_PROXY=1 npm run grading:eval -- ...` で動かす。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REFLECTION_AI_CANDIDATES_MAX } from "../src/config/limits";
import {
  defaultEvalResultsPath,
  mergeEvalResults,
  readEvalResults,
  serializeEvalResults,
  type EvalResults,
} from "../src/lib/content/eval-results";
import { loadAllAssignments, loadExtraAssignments } from "../src/lib/content/load";
import {
  loadAllMistakeBanks,
  reflectionCandidates,
  type MistakeBank,
  type MistakeEntry,
} from "../src/lib/content/mistake";
import type { Judgment } from "../src/lib/grading/grade";
import { requestReflectionVerdicts, type ReflectionAiOutcome } from "../src/lib/grading/reflection-client";
import { looksLikeInstruction } from "../src/lib/grading/reflection-guard";
import { buildReflectionInput } from "../src/lib/grading/reflection-prompt";

const TARGET = 0.9;
const MAX_LIMIT = 60;
const MIN_DELAY_SEC = 25; // 1 回約 3,000 トークンを 25 秒ごと＝1 分約 7,200 で、1 分の枠 8,000 に収まる
const DEFAULT_ASSIGNMENT_LIMIT = 10;
const RATE_LIMIT_WAIT_MS = 60_000;

const USAGE = [
  "使い方:",
  "  npm run grading:eval -- --limit <1〜60>",
  "  npm run grading:eval -- --assignment <課題 id> [--limit <1〜60>]",
  `  --delay <秒>  呼び出しの間（${MIN_DELAY_SEC} 以上、既定 ${MIN_DELAY_SEC}）`,
].join("\n");

export type EvalArgs = { limit?: number; assignment?: string; delaySec: number };

/** 引数を読む。--limit は 1〜60。--limit と --assignment のどちらも無ければ error。--delay は 25 以上（既定 25）。 */
export function parseEvalArgs(argv: string[]): EvalArgs | { error: string } {
  let limit: number | undefined;
  let assignment: string | undefined;
  let delaySec = MIN_DELAY_SEC;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === "--limit") {
      const n = Number(value);
      if (value === undefined || !Number.isInteger(n) || n < 1 || n > MAX_LIMIT) {
        return { error: `--limit には 1〜${MAX_LIMIT} の整数を書いてください` };
      }
      limit = n;
      i++;
    } else if (flag === "--assignment") {
      if (value === undefined || value === "" || value.startsWith("--")) {
        return { error: "--assignment には課題 id を書いてください" };
      }
      assignment = value;
      i++;
    } else if (flag === "--delay") {
      const n = Number(value);
      if (value === undefined || !Number.isFinite(n) || n < MIN_DELAY_SEC) {
        return { error: `--delay には ${MIN_DELAY_SEC} 以上の秒数を書いてください（1 分の枠に収めるため）` };
      }
      delaySec = n;
      i++;
    } else {
      return { error: `知らない引数です: ${flag}` };
    }
  }
  if (limit === undefined && assignment === undefined) {
    return { error: "--limit か --assignment のどちらかで件数を決めてください（保存庫の全部は回しません）" };
  }
  return {
    ...(assignment !== undefined ? { assignment } : {}),
    ...(limit !== undefined ? { limit } : {}),
    delaySec,
  };
}

export interface EvalCase {
  assignmentId: string;
  entry: MistakeEntry;
  /** 正解ラベル。violated＝hits が考察の基準だけ、ok＝hits に考察の基準を含まない */
  expected: "ok" | "violated";
  /** violated で、その課題の候補（reflectionCandidates）がこの例 1 件だけ（答えが候補にある） */
  leaky: boolean;
}

const byId = (a: MistakeEntry, b: MistakeEntry) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** 1 課題の例を、考察だけの例（violated）と考察を含まない例（ok）を id 順に交互に並べる */
function casesOf(bank: MistakeBank, aiIds: string[]): EvalCase[] {
  const ai = new Set(aiIds);
  const usable = bank.entries.filter((e) => e.example !== true).sort(byId);
  const violated = usable.filter((e) => e.hits.length > 0 && e.hits.every((h) => ai.has(h)));
  // プログラムの基準にも当たる例（考察と両方）は、ラベルが考察だけの判断にならないので除く
  const ok = usable.filter((e) => !e.hits.some((h) => ai.has(h)));
  const candidates = reflectionCandidates(bank, aiIds, REFLECTION_AI_CANDIDATES_MAX);
  const leakyIds = candidates.length === 1 ? new Set([candidates[0].id]) : new Set<string>();
  const out: EvalCase[] = [];
  for (let i = 0; i < Math.max(violated.length, ok.length); i++) {
    if (i < violated.length) {
      const entry = violated[i];
      out.push({ assignmentId: bank.assignmentId, entry, expected: "violated", leaky: leakyIds.has(entry.id) });
    }
    if (i < ok.length) out.push({ assignmentId: bank.assignmentId, entry: ok[i], expected: "ok", leaky: false });
  }
  return out;
}

/**
 * 測る例を選ぶ（§13.2）。example: true とプログラムの基準にも当たる例を除き、課題ごとに violated と ok を
 * 交互に並べ、課題をまたいで 1 件ずつ順に回し、limit で止める。assignment のときはその課題だけ（既定 10 件）。
 */
export function selectEvalCases(
  banks: MistakeBank[],
  aiIdsByAssignment: Map<string, string[]>,
  opts: { limit?: number; assignment?: string },
): EvalCase[] {
  const limit = opts.limit ?? (opts.assignment !== undefined ? DEFAULT_ASSIGNMENT_LIMIT : 0);
  const perAssignment = [...banks]
    .filter((b) => opts.assignment === undefined || b.assignmentId === opts.assignment)
    .sort((a, b) => (a.assignmentId < b.assignmentId ? -1 : a.assignmentId > b.assignmentId ? 1 : 0))
    .map((b) => {
      const aiIds = aiIdsByAssignment.get(b.assignmentId) ?? [];
      return aiIds.length === 0 ? [] : casesOf(b, aiIds);
    })
    .filter((list) => list.length > 0);
  const out: EvalCase[] = [];
  for (let round = 0; out.length < limit; round++) {
    let added = false;
    for (const list of perAssignment) {
      if (round >= list.length) continue;
      out.push(list[round]);
      added = true;
      if (out.length >= limit) break;
    }
    if (!added) break;
  }
  return out;
}

/** 例の考察・html・css・js の生の文字列のどれかに looksLikeInstruction が当たるか（AI の答えとは掛け合わせない） */
export function evalGuarded(entry: MistakeEntry): boolean {
  return [entry.reflection, entry.html, entry.css, entry.js].some((s) => looksLikeInstruction(s));
}

function pct(n: number, d: number): string {
  return d === 0 ? "-" : `${((n / d) * 100).toFixed(1)}%`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Tally {
  matched: number;
  total: number;
}
const tally = (): Tally => ({ matched: 0, total: 0 });

async function main(): Promise<number> {
  const args = parseEvalArgs(process.argv.slice(2));
  if ("error" in args) {
    console.error(`grading:eval: ${args.error}\n${USAGE}`);
    return 1;
  }
  const evalKey = process.env.GROQ_EVAL_API_KEY?.trim();
  if (!evalKey) {
    console.log(
      "grading:eval: 別の Groq の組織のキーを GROQ_EVAL_API_KEY に入れてください（本番の枠を食わないため、GROQ_API_KEY は使いません）。飛ばします。",
    );
    return 0;
  }

  // 保存庫は発展課題のぶんもあるので、両方から探す
  const assignments = [...loadAllAssignments(), ...loadExtraAssignments()];
  const byAssignment = new Map(assignments.map((a) => [a.id, a]));
  const aiIdsByAssignment = new Map(
    assignments.map((a) => [a.id, a.criteria.filter((c) => c.check.type === "ai").map((c) => c.id)]),
  );
  const banks = loadAllMistakeBanks();
  if (args.assignment !== undefined && !banks.some((b) => b.assignmentId === args.assignment)) {
    console.error(`grading:eval: 課題「${args.assignment}」の保存庫がありません`);
    return 1;
  }
  const cases = selectEvalCases(banks, aiIdsByAssignment, args);
  // 前の記録が壊れていたら、測る前に止める（測ったあとで書けないと、呼び出しが無駄になる）
  const resultsPath = defaultEvalResultsPath();
  let previousResults: EvalResults;
  try {
    previousResults = readEvalResults(resultsPath);
  } catch (e) {
    console.error(`grading:eval: 一致率の記録を読めません。直すか消してください: ${(e as Error).message}`);
    return 1;
  }
  const env = { ...process.env, GROQ_API_KEY: evalKey };

  console.log("==== この測定が測るもの・測らないもの ====");
  console.log("- requestReflectionVerdicts（AI の 1 回の採点）を直接呼びます。gradeReflection の中の guard（✓ を guarded にする）と、");
  console.log("  ひとことの決め方（候補の explain か AI の note、unknown）は通りません。一致率は AI の fits だけで数えます。");
  console.log("- guarded の数は、例の考察・html・css・js の生の文字列に looksLikeInstruction をかけて数えたもので、");
  console.log("  AI の答えには掛け合わせません（別の数として出すだけです）。");
  console.log("- violated の例は example でない考察だけの例なので、その例自身が候補に入り、指示文に自分の explain が載ります。");
  console.log("  候補がその 1 件だけの課題の violated の例は「候補 1 件（答えが候補にある）」として別に出し、全体の一致率から外します。");
  console.log(`\n${cases.length} 件を測ります（呼び出しの間 ${args.delaySec} 秒）\n`);

  const perAssignment = new Map<string, Tally>();
  const overall = tally();
  const leakyTally = tally();
  const unavailable: Record<string, number> = {};
  const mismatches: string[] = [];
  let guarded = 0;
  const tokens: number[] = [];
  let calls = 0;

  for (const c of cases) {
    const a = byAssignment.get(c.assignmentId);
    const bank = banks.find((b) => b.assignmentId === c.assignmentId) ?? null;
    if (!a) continue;
    const aiIds = new Set(aiIdsByAssignment.get(a.id) ?? []);
    if (evalGuarded(c.entry)) guarded++;

    // プログラム判定で ✗ の基準は、例の hits のうち考察以外のもの（mistakes:verify が実行時と一致することを確かめている）
    const judgments: Judgment[] = a.criteria
      .filter((cr) => !aiIds.has(cr.id) && c.entry.hits.includes(cr.id))
      .map((cr) => ({
        criterionId: cr.id,
        condition: cr.condition,
        explain: cr.explain,
        deduct: cr.deduct,
        status: "violated" as const,
      }));
    const input = buildReflectionInput(
      a,
      { html: c.entry.html, css: c.entry.css, js: c.entry.js, reflection: c.entry.reflection, judgments },
      bank,
    );

    if (calls > 0) await sleep(args.delaySec * 1000);
    calls++;
    let outcome: ReflectionAiOutcome = await requestReflectionVerdicts(input, { env });
    if (outcome.status === "unavailable" && outcome.reason === "rate_limited") {
      console.log(`  ${c.assignmentId}/${c.entry.id}: 回数制限のため 60 秒待ってやり直します`);
      await sleep(RATE_LIMIT_WAIT_MS);
      outcome = await requestReflectionVerdicts(input, { env });
    }

    if (outcome.status === "unavailable") {
      unavailable[outcome.reason] = (unavailable[outcome.reason] ?? 0) + 1;
      console.log(`  ${c.assignmentId}/${c.entry.id}: unavailable（${outcome.reason}）`);
      continue;
    }
    if (outcome.totalTokens !== undefined) tokens.push(outcome.totalTokens);

    // 考察の基準ごとに、hits に入っていれば fits=false、入っていなければ fits=true が正解
    const matched = [...aiIds].every((id) => {
      const got = outcome.verdicts.find((v) => v.criterionId === id)?.fits;
      return got === !c.entry.hits.includes(id);
    });
    // 課題ごとの数（_eval-results.json に残す）は、候補 1 件（leaky）の例も入れる。全体の一致率は外すので、同じ回でも値がずれることがある
    const t = perAssignment.get(c.assignmentId) ?? tally();
    perAssignment.set(c.assignmentId, t);
    t.total++;
    if (matched) t.matched++;
    const bucket = c.leaky ? leakyTally : overall;
    bucket.total++;
    if (matched) bucket.matched++;
    else mismatches.push(`${c.assignmentId}/${c.entry.id}（正解 ${c.expected}${c.leaky ? "・候補 1 件" : ""}）`);
    console.log(`  ${c.assignmentId}/${c.entry.id}: ${matched ? "一致" : "不一致"}`);
  }

  console.log("\n==== 課題ごと ====");
  for (const [id, t] of perAssignment) console.log(`  ${id}: ${pct(t.matched, t.total)}（${t.matched} / ${t.total}）`);
  if (perAssignment.size > 0) {
    const merged = mergeEvalResults(previousResults, perAssignment, new Date().toISOString());
    fs.writeFileSync(resultsPath, serializeEvalResults(merged));
    console.log(`  → ${path.relative(process.cwd(), resultsPath)} に記録しました（${perAssignment.size} 課題）`);
    // 前の記録は課題ごとに置きかわる。--limit の少ない例でも上書きするので、そのことを出しておく
    if (args.limit !== undefined) {
      console.log(`    ※ --limit ${args.limit} で測った件数で、前の記録を上書きしています（件数は total で見られます）`);
    }
  }

  console.log("\n==== まとめ ====");
  console.log(
    `全体の一致率: ${pct(overall.matched, overall.total)}（${overall.matched} / ${overall.total}、目標 ${TARGET * 100}%）` +
      "  ※ violated の例はすべて自分が候補に入っています",
  );
  console.log(
    `候補 1 件（答えが候補にある）の violated の例: ${pct(leakyTally.matched, leakyTally.total)}（${leakyTally.matched} / ${leakyTally.total}。全体からは外しています）`,
  );
  console.log(`guarded（例の生の文字列に指示の形がある）: ${guarded} 件`);
  const unavailableTotal = Object.values(unavailable).reduce((x, y) => x + y, 0);
  console.log(
    `unavailable: ${unavailableTotal} 件` +
      (unavailableTotal > 0
        ? `（${Object.entries(unavailable)
            .map(([k, v]) => `${k} ${v}`)
            .join("、")}）`
        : ""),
  );
  if (tokens.length > 0) {
    const sum = tokens.reduce((x, y) => x + y, 0);
    console.log(
      `トークン: 合計 ${sum.toLocaleString()}、1 回の平均 ${Math.round(sum / tokens.length).toLocaleString()}、最大 ${Math.max(...tokens).toLocaleString()}（${tokens.length} 回分）`,
    );
  } else {
    console.log("トークン: 応答に usage がありませんでした");
  }
  if (mismatches.length > 0) {
    console.log("一致しなかったもの:");
    for (const m of mismatches) console.log(`  ${m}`);
  }
  if (overall.total > 0 && overall.matched / overall.total < TARGET) {
    console.log("目標に届いていません。基準の文・手本・指示を見直してください（リリースは止めません）。");
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
