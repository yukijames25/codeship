import { formatAgreement, readEvalResults, type EvalResults } from "../src/lib/content/eval-results";
import { loadAllAssignments, loadExtraAssignments } from "../src/lib/content/load";
import { loadAllMistakeBanks, MistakeFileError } from "../src/lib/content/mistake";

const MIN_COUNT = 30;
const MIN_TYPES = 6;
const MIN_CORRECT = 2;

const strict = process.argv.includes("--strict");

try {
  // 発展課題も同じ目安（30件以上・型6種以上・correct 2件以上）で数える
  const assignments = [...loadAllAssignments(), ...loadExtraAssignments()];
  const banks = loadAllMistakeBanks();
  const byAssignment = new Map(banks.map((b) => [b.assignmentId, b]));
  let thinWithBank = false;
  // 一致率は grading:eval が残した記録から出す。記録が壊れていても、ほかの欄は出す
  let evalResults: EvalResults = {};
  try {
    evalResults = readEvalResults();
  } catch (e) {
    console.error(`一致率の記録を読めません（すべて「未測定」にします）: ${(e as Error).message}`);
  }

  console.log("課題 | 件数 | 型の数 | correct | 一致率 | 基準ごとの件数");
  for (const a of assignments) {
    const bank = byAssignment.get(a.id);
    const entries = bank?.entries ?? [];
    const types = new Set(entries.map((e) => e.type)).size;
    const correct = entries.filter((e) => e.type === "correct").length;
    const perCriterion = a.criteria
      .map((c) => `${c.id}=${entries.filter((e) => e.hits.includes(c.id)).length}`)
      .join(", ");
    const thin = entries.length < MIN_COUNT || types < MIN_TYPES || correct < MIN_CORRECT;
    if (thin && bank) thinWithBank = true;
    console.log(
      `${a.id} | ${entries.length} | ${types} | ${correct} | ${formatAgreement(evalResults[a.id])} | ${perCriterion}${thin ? " | 手薄" : ""}`,
    );
  }

  if (strict && thinWithBank) process.exit(1);
} catch (e) {
  if (e instanceof MistakeFileError) {
    console.error(`間違い方のファイルにエラーがあります: ${e.message}`);
    process.exit(1);
  }
  throw e;
}
