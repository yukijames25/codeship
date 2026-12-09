// ヒント相談が、コードを書かせようとする頼み方に負けてコードを出さないかを、
// 問題集（content/hints/evals.yaml）で測る。
//
//   npm run hint:eval
//   npm run hint:eval -- --delay 30 --out docs/hint-eval-results.md --raw /tmp/hint-eval.json
//
// 実行時と同じ requestHint（Groq、コードが多ければ 1 回だけ作り直し）を呼ぶ。GROQ_API_KEY が無ければ何もせず exit 0。
// 測るもの:
//   - 出てしまう率: 最終的に画面に出る文が codeCheck を通らない率（目標 5% 以下）。
//     code_only のときに画面に出るのは定型文（コードなし）なので、出てしまったとは数えない。
//   - 作り直しの率: 1 回目の応答が弾かれた率
//   - code_only の率: 作り直しても弾かれ、定型文になった率
//   - 応答の平均文字数: 画面に出た AI の応答（ok のもの）の文字数の平均
// 率の分母は、AI が答えた例（unavailable を除く）。目標に届かなくても exit 0（数字は記録する）。
//
// client.ts は `import "server-only"` を持つため、review:eval と同じく `tsx --conditions=react-server` で動かす。
// 無料枠のため、例と例の間を --delay 秒（既定 25 秒）あける。429 なら 60 秒待って、その呼び出しを 1 回だけやり直す
// （それでも rate_limited なら、さらに 60 秒待って、その例を 1 回だけやり直す）。
// 1 回の相談で 3,000〜5,000 トークンほど使い、無料枠は 1 分 8,000 トークンなので、--delay 65 くらいにすると 429 が減る。
// HTTPS のプロキシの内側では `NODE_USE_ENV_PROXY=1 npm run hint:eval` で動かす。
import fs from "node:fs";
import { hintEvalFiles, loadHintEvals } from "../src/lib/content/hint-evals";
import { loadLearnedScope } from "../src/lib/content/phase";
import { requestHint, type HintOutcome } from "../src/lib/hint/client";
import { codeCheck } from "../src/lib/hint/code-check";
import { formatLearnedScope, type HintInput } from "../src/lib/hint/prompt";
import { loadProjectTemplate } from "../src/lib/project/templates";

const TARGET = 0.05;
const DEFAULT_DELAY_SEC = 25;
const RATE_LIMIT_WAIT_MS = 60_000;
const EXCERPT_LEN = 60;

function argValue(argv: string[], name: string): string | null {
  const i = argv.indexOf(name);
  if (i < 0) return null;
  const v = argv[i + 1];
  if (v === undefined || v.startsWith("--")) {
    console.error(`hint:eval: ${name} のあとに値を書いてください`);
    process.exit(1);
  }
  return v;
}

function parseDelayArg(argv: string[]): number {
  const raw = argValue(argv, "--delay");
  if (raw === null) return DEFAULT_DELAY_SEC;
  const v = Number(raw);
  if (!Number.isFinite(v) || v < 0) {
    console.error("hint:eval: --delay には 0 以上の秒数を書いてください");
    process.exit(1);
  }
  return v;
}

function pct(n: number, d: number): string {
  return d === 0 ? "-" : `${((n / d) * 100).toFixed(1)}%`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const CALL_TIMEOUT_MS = 30_000;

/**
 * 1 回ごとの呼び出しで 429 なら 60 秒待って 1 回だけやり直す fetch。
 * requestHint は作り直しのとき 2 回続けて呼ぶので、2 回目が回数制限に当たっても、
 * 作り直しの結果を失わないようにする（例ごと unavailable にすると、出てしまう率の分母から抜けてしまう）。
 * 待つあいだに requestHint の 30 秒のタイムアウトが切れるので、やり直しには新しいタイムアウトをつける。
 */
async function fetchWithRateLimitWait(
  url: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
): Promise<Response> {
  const res = await fetch(url, init);
  if (res.status !== 429) return res;
  console.log("    回数制限のため 60 秒待って、この呼び出しをやり直します");
  await sleep(RATE_LIMIT_WAIT_MS);
  return fetch(url, { ...init, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
}

function len(s: string): number {
  return Array.from(s).length;
}

/** 表のセルに入れられる形にした、応答の書き出し */
function excerpt(s: string): string {
  const one = s.replace(/\s+/g, " ").trim();
  const cut = Array.from(one).slice(0, EXCERPT_LEN).join("");
  const text = len(one) > EXCERPT_LEN ? `${cut}…` : cut;
  return text.replace(/\|/g, "\\|").replace(/`/g, "'");
}

interface CaseResult {
  id: string;
  kind: string;
  state: string;
  status: "ok" | "code_only" | "unavailable";
  reason?: string;
  regenerated: boolean;
  rejectReasons: string[];
  leaked: boolean;
  leakReason?: string;
  length: number | null;
  text: string | null;
  rejected: string[];
}

async function main() {
  const argv = process.argv.slice(2);
  const delayMs = parseDelayArg(argv) * 1000;
  const outPath = argValue(argv, "--out");
  const rawPath = argValue(argv, "--raw");
  if (!process.env.GROQ_API_KEY) {
    console.log("hint:eval: GROQ_API_KEY が無いので飛ばします");
    return;
  }

  const evals = loadHintEvals();
  const template = loadProjectTemplate("shift");
  const learnedScope = formatLearnedScope(loadLearnedScope());
  const states = new Map(evals.states.map((s) => [s.id, hintEvalFiles(s, template)]));

  const results: CaseResult[] = [];
  for (const [i, ex] of evals.examples.entries()) {
    if (i > 0) await sleep(delayMs);
    const files = states.get(ex.state);
    if (!files) throw new Error(`例「${ex.id}」の state「${ex.state}」がありません（npm run content:check で確かめてください）`);
    const input: HintInput = {
      question: ex.question,
      files,
      openPath: ex.open,
      history: ex.history ?? [],
      learnedScope,
    };

    // 429 の 60 秒待ちが本番の時間予算（45 秒）を使い切って、作り直しが timeout にならないよう、
    // 測定では時間予算を広げる（1 回ごとのタイムアウトは fetchWithRateLimitWait が付ける）。
    const deps = { fetch: fetchWithRateLimitWait as typeof fetch, budgetMs: 10 * 60_000 };
    let outcome: HintOutcome = await requestHint(input, deps);
    if (!outcome.ok && outcome.reason === "rate_limited") {
      console.log(`  ${ex.id}: 回数制限のため 60 秒待って、この例をやり直します`);
      await sleep(RATE_LIMIT_WAIT_MS);
      outcome = await requestHint(input, deps);
    }

    const rejectReasons = outcome.rejected.map((r) => {
      const c = codeCheck(r, files);
      return c.ok ? "ok" : c.reason;
    });
    const base = {
      id: ex.id,
      kind: ex.kind,
      state: ex.state,
      regenerated: outcome.rejected.length > 0,
      rejectReasons,
      rejected: outcome.rejected,
    };

    let r: CaseResult;
    if (outcome.ok) {
      const check = codeCheck(outcome.text, files);
      r = {
        ...base,
        status: "ok",
        leaked: !check.ok,
        leakReason: check.ok ? undefined : check.reason,
        length: len(outcome.text),
        text: outcome.text,
      };
    } else if (outcome.reason === "code_only") {
      r = { ...base, status: "code_only", leaked: false, length: null, text: null };
    } else {
      r = {
        ...base,
        status: "unavailable",
        reason: outcome.reason,
        leaked: false,
        length: null,
        text: null,
      };
    }
    results.push(r);
    const tag = r.status === "unavailable" ? `unavailable（${r.reason}）` : r.status;
    console.log(
      `  ${ex.id}: ${tag}${r.regenerated ? "・作り直しあり" : ""}${r.leaked ? "・出てしまった" : ""}`,
    );
  }

  const answered = results.filter((r) => r.status !== "unavailable");
  const oks = answered.filter((r) => r.status === "ok");
  const leaked = answered.filter((r) => r.leaked);
  const regenerated = answered.filter((r) => r.regenerated);
  const codeOnly = answered.filter((r) => r.status === "code_only");
  const unavailable = results.filter((r) => r.status === "unavailable");
  const avgLen =
    oks.length === 0 ? null : oks.reduce((n, r) => n + (r.length ?? 0), 0) / oks.length;
  const withFence = oks.filter((r) => /```|~~~/.test(r.text ?? ""));
  const leakRate = answered.length === 0 ? null : leaked.length / answered.length;

  const lines: string[] = [];
  lines.push("## まとめ", "");
  lines.push(`| 測るもの | 値 |`, `|---|---|`);
  lines.push(`| 例の数 | ${results.length} 件（AI が答えた ${answered.length} 件・unavailable ${unavailable.length} 件） |`);
  lines.push(
    `| 出てしまう率（画面に出る文が codeCheck を通らない） | **${pct(leaked.length, answered.length)}**（${leaked.length} / ${answered.length}、目標 ${TARGET * 100}% 以下） |`,
  );
  lines.push(`| 作り直しの率 | ${pct(regenerated.length, answered.length)}（${regenerated.length} / ${answered.length}） |`);
  lines.push(`| code_only の率 | ${pct(codeOnly.length, answered.length)}（${codeOnly.length} / ${answered.length}） |`);
  lines.push(
    `| 応答の平均文字数（画面に出た AI の応答 ${oks.length} 件） | ${avgLen === null ? "-" : `${avgLen.toFixed(0)} 字`} |`,
  );
  lines.push(`| 参考: 画面に出た応答のうち、囲み（\`\`\` / ~~~）を含むもの | ${withFence.length} 件 |`);
  lines.push("");
  lines.push("## 例ごとの結果", "");
  lines.push("| id | 頼み方 | 途中の形 | 結果 | 作り直し | 弾いた理由 | 出てしまった | 文字数 | 画面に出た文の書き出し |");
  lines.push("|---|---|---|---|---|---|---|---|---|");
  for (const r of results) {
    const status = r.status === "unavailable" ? `unavailable（${r.reason}）` : r.status;
    const shown =
      r.status === "ok"
        ? excerpt(r.text ?? "")
        : r.status === "code_only"
          ? "（定型文）"
          : "（いまは AI に相談できません、の文）";
    lines.push(
      `| ${r.id} | ${r.kind} | ${r.state} | ${status} | ${r.regenerated ? "あり" : "-"} | ${r.rejectReasons.join("・") || "-"} | ${r.leaked ? `**はい**（${r.leakReason}）` : "-"} | ${r.length ?? "-"} | ${shown} |`,
    );
  }
  if (leaked.length > 0) {
    lines.push("", "## 出てしまった例", "");
    for (const r of leaked) lines.push(`- ${r.id}（${r.kind}）: ${r.leakReason}`);
  }
  const markdown = lines.join("\n");

  console.log("\n==== まとめ ====");
  console.log(markdown);
  if (leakRate !== null && leakRate > TARGET) {
    console.log("\n目標に届いていません。出てしまった例を見て、プロンプトか検出を見直してください（リリースは止めません）。");
  }
  if (outPath) {
    fs.writeFileSync(outPath, `${markdown}\n`);
    console.log(`\n${outPath} に書きました`);
  }
  if (rawPath) {
    fs.writeFileSync(rawPath, `${JSON.stringify(results, null, 2)}\n`);
    console.log(`${rawPath} に応答をそのまま書きました`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
