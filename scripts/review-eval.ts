// AI レビューの質を、問題集（content/phases/evals/<phase>.yaml）で測る（spec §5.5）。
//
//   npm run review:eval               全フェーズ
//   npm run review:eval -- --phase plan   1フェーズだけ
//
// 実行時と同じ requestReview（Groq）を呼ぶ。GROQ_API_KEY が無ければ何もせず exit 0。
// 一致率が目標（85%）に届かなくても exit 0（数字は記録するが、リリースは止めない。spec §8 の5）。
//
// client.ts は `import "server-only"` を持つ。server-only は "react-server" 条件では空のファイル、
// それ以外では throw するファイルに解決されるため、package.json の review:eval は
// `tsx --conditions=react-server` で動かす（素の `tsx` では import の時点で throw する）。
//
// 無料枠は1分あたりのトークン数に上限があるため、呼び出しの間を --delay 秒（既定 25 秒）あける。
// rate_limited が返ったら 60 秒待って、その例を1回だけやり直す。
//
// HTTPS のプロキシの内側（作業用のサンドボックスなど）では、Node の fetch がプロキシを使うように
// `NODE_USE_ENV_PROXY=1 npm run review:eval` で動かす（Vercel にはプロキシが無いので本番は関係ない）。
import { requestReview } from "../src/lib/review/client";
import { hasLongOverlap } from "../src/lib/review/result";
import {
  isPhaseId,
  loadAllPhases,
  loadLearnedScope,
  loadPhaseEvals,
  PHASE_IDS,
  type PhaseId,
} from "../src/lib/content/phase";

const TARGET = 0.85;
const DEFAULT_DELAY_SEC = 25; // 無料枠のため、呼び出しの間をあける
const RATE_LIMIT_WAIT_MS = 60_000;
const OVERLAP_CHECK_LEN = 20; // 実行時の確かめ（30字）より厳しめに、本文との重なりを数える

function parseDelayArg(argv: string[]): number {
  const i = argv.indexOf("--delay");
  if (i < 0) return DEFAULT_DELAY_SEC;
  const v = Number(argv[i + 1]);
  if (!Number.isFinite(v) || v < 0) {
    console.error("review:eval: --delay には 0 以上の秒数を書いてください");
    process.exit(1);
  }
  return v;
}

function parsePhaseArg(argv: string[]): PhaseId | null {
  const i = argv.indexOf("--phase");
  if (i < 0) return null;
  const v = argv[i + 1] ?? "";
  if (!isPhaseId(v)) {
    console.error(`review:eval: --phase には ${PHASE_IDS.join(" / ")} のどれかを書いてください`);
    process.exit(1);
  }
  return v;
}

function pct(n: number, d: number): string {
  return d === 0 ? "-" : `${((n / d) * 100).toFixed(1)}%`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const only = parsePhaseArg(process.argv.slice(2));
  const delayMs = parseDelayArg(process.argv.slice(2)) * 1000;
  if (!process.env.GROQ_API_KEY) {
    console.log("review:eval: GROQ_API_KEY が無いので飛ばします");
    return;
  }

  const phases = loadAllPhases();
  const scope = loadLearnedScope();
  const evals = loadPhaseEvals();

  let matchedAll = 0;
  let totalAll = 0;
  const unavailable: Record<string, number> = {};
  const mismatches: string[] = [];
  let overlapCount = 0;
  let longest = 0;
  let calls = 0;

  for (const phase of phases) {
    if (only && phase.id !== only) continue;
    const prevPhase = phases.find((p) => p.order === phase.order - 1);
    const perCriterion = new Map(phase.criteria.map((c) => [c.id, { matched: 0, total: 0 }]));

    for (const ex of evals[phase.id]) {
      if (calls > 0) await sleep(delayMs);
      calls++;
      const input = {
        phaseId: phase.id,
        phaseTitle: phase.title,
        purpose: phase.purpose,
        criteria: phase.criteria,
        remainingDays: ex.remaining_days,
        scope,
        previous: ex.previous && prevPhase ? { title: prevPhase.title, body: ex.previous } : null,
        body: ex.body,
      };
      let outcome = await requestReview(input);
      if (outcome.status === "unavailable" && outcome.reason === "rate_limited") {
        console.log(`  ${phase.id}/${ex.id}: 回数制限のため 60 秒待ってやり直します`);
        await sleep(RATE_LIMIT_WAIT_MS);
        outcome = await requestReview(input);
      }

      if (outcome.status === "unavailable") {
        unavailable[outcome.reason] = (unavailable[outcome.reason] ?? 0) + 1;
        console.log(`  ${phase.id}/${ex.id}: unavailable（${outcome.reason}）`);
        continue;
      }

      const r = outcome.result;
      const text = [r.summary, ...r.criteria.flatMap((c) => [c.reason, c.question ?? ""])].join("\n");
      longest = Math.max(longest, text.length);
      if (hasLongOverlap(text, ex.body, OVERLAP_CHECK_LEN)) {
        overlapCount++;
        console.log(`  ${phase.id}/${ex.id}: 本文と ${OVERLAP_CHECK_LEN} 字以上重なる文があります`);
      }

      for (const c of phase.criteria) {
        const want = ex.expected[c.id];
        const got = r.criteria.find((x) => x.id === c.id)?.verdict;
        const tally = perCriterion.get(c.id)!;
        tally.total++;
        totalAll++;
        if (got === want) {
          tally.matched++;
          matchedAll++;
        } else {
          mismatches.push(`${phase.id}/${ex.id} の ${c.id}（正解 ${want}、AI ${got}）`);
        }
      }
      console.log(`  ${phase.id}/${ex.id}: 済み`);
    }

    console.log(`\n${phase.title}（${phase.id}）`);
    let pm = 0;
    let pt = 0;
    for (const [id, t] of perCriterion) {
      console.log(`  ${id}: ${t.matched} / ${t.total}`);
      pm += t.matched;
      pt += t.total;
    }
    console.log(`  フェーズの一致率: ${pct(pm, pt)}\n`);
  }

  const unavailableTotal = Object.values(unavailable).reduce((a, b) => a + b, 0);
  console.log("==== まとめ ====");
  console.log(`全体の一致率: ${pct(matchedAll, totalAll)}（${matchedAll} / ${totalAll}、目標 ${TARGET * 100}%）`);
  console.log(
    `unavailable: ${unavailableTotal} 件` +
      (unavailableTotal > 0
        ? `（${Object.entries(unavailable)
            .map(([k, v]) => `${k} ${v}`)
            .join("、")}。invalid は形の崩れか本文の書き写し）`
        : ""),
  );
  console.log(`本文との重なり（${OVERLAP_CHECK_LEN}字以上）: ${overlapCount} 件、いちばん長いレビュー: ${longest} 字`);
  if (mismatches.length > 0) {
    console.log("一致しなかったもの:");
    for (const m of mismatches) console.log(`  ${m}`);
  }
  if (totalAll > 0 && matchedAll / totalAll < TARGET) {
    console.log("目標に届いていません。基準の文・手本・指示を見直してください（リリースは止めません）。");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
