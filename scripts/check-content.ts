import { checkLessonFigures, checkLessonRefs, LessonFileError, lessonLengthWarnings, loadAllLessons } from "../src/lib/content/lesson";
import { checkMistakeRefs, loadAllMistakeBanks, MistakeFileError } from "../src/lib/content/mistake";
import { AssignmentFileError, loadAllAssignments } from "../src/lib/content/load";
import {
  checkPhaseEvals,
  checkPhases,
  loadAllPhases,
  loadLearnedScope,
  loadPhaseEvals,
  PhaseFileError,
} from "../src/lib/content/phase";

try {
  const assignments = loadAllAssignments();
  const lessons = loadAllLessons();
  console.log(`${assignments.length}件の課題を確認しました`);
  console.log(`${lessons.length}件の解説を確認しました`);
  for (const w of lessonLengthWarnings(lessons)) console.warn(`警告: ${w}`);
  const banks = loadAllMistakeBanks();
  const entryCount = banks.reduce((n, b) => n + b.entries.length, 0);
  console.log(`${entryCount}件の間違い方を確認しました`);
  const phases = loadAllPhases();
  loadLearnedScope();
  console.log(`${phases.length}件のフェーズを確認しました`);
  const evals = loadPhaseEvals();
  const evalCount = Object.values(evals).reduce((n, xs) => n + xs.length, 0);
  console.log(`${evalCount}件の問題集の例を確認しました`);
  const errors = [
    ...checkLessonRefs(assignments, lessons),
    ...checkLessonFigures(lessons),
    ...checkMistakeRefs(banks, assignments),
    ...checkPhases(phases),
    ...checkPhaseEvals(phases, evals),
  ];
  if (errors.length > 0) {
    for (const m of errors) console.error(m);
    process.exit(1);
  }
} catch (e) {
  if (e instanceof AssignmentFileError) {
    console.error(`課題ファイルにエラーがあります: ${e.message}`);
    process.exit(1);
  }
  if (e instanceof LessonFileError) {
    console.error(`解説ファイルにエラーがあります: ${e.message}`);
    process.exit(1);
  }
  if (e instanceof MistakeFileError) {
    console.error(`間違い方のファイルにエラーがあります: ${e.message}`);
    process.exit(1);
  }
  if (e instanceof PhaseFileError) {
    console.error(`フェーズのファイルにエラーがあります: ${e.message}`);
    process.exit(1);
  }
  throw e;
}
