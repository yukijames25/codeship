import {
  checkExtraLessonRefs,
  checkLessonFigures,
  checkLessonRefs,
  LessonFileError,
  lessonLengthWarnings,
  loadAllLessons,
  loadExtraLessons,
} from "../src/lib/content/lesson";
import { checkMistakeExamples, checkMistakeRefs, loadAllMistakeBanks, MistakeFileError } from "../src/lib/content/mistake";
import { AssignmentFileError, loadAllAssignments, loadExtraAssignments } from "../src/lib/content/load";
import {
  checkPhaseEvals,
  checkPhases,
  loadAllPhases,
  loadLearnedScope,
  loadPhaseEvals,
  PhaseFileError,
} from "../src/lib/content/phase";
import { checkHintEvals, HintEvalFileError, loadHintEvals } from "../src/lib/content/hint-evals";
import { validateFiles } from "../src/lib/project/files";
import {
  checkProjectGuide,
  loadProjectGuide,
  loadProjectTemplate,
  ProjectGuideError,
  TEMPLATE_IDS,
} from "../src/lib/project/templates";

/**
 * ひな形のファイルが、プロジェクトのファイルの規則（validateFiles）に合うかと、
 * 作り方の道すじ（guide.yaml）の中身を確かめる。
 */
function checkProjectTemplates(assignmentIds: Set<string>, lessonIds: Set<string>): string[] {
  const errors: string[] = [];
  for (const id of TEMPLATE_IDS) {
    const files = loadProjectTemplate(id);
    const result = validateFiles(files);
    if (!result.ok) errors.push(`ひな形 ${id}: ${result.message}`);
    const guide = loadProjectGuide(id);
    if (guide) errors.push(...checkProjectGuide(`ひな形 ${id}`, guide, { assignmentIds, lessonIds, files }));
  }
  return errors;
}

try {
  // 発展課題（track: extra）とその解説も、必須と同じように確かめる
  const coreAssignments = loadAllAssignments();
  const extraAssignments = loadExtraAssignments();
  const assignments = [...coreAssignments, ...extraAssignments];
  const coreLessons = loadAllLessons();
  const extraLessons = loadExtraLessons();
  const lessons = [...coreLessons, ...extraLessons];
  console.log(`${coreAssignments.length}件の課題を確認しました`);
  console.log(`${coreLessons.length}件の解説を確認しました`);
  if (extraAssignments.length > 0 || extraLessons.length > 0) {
    console.log(`${extraAssignments.length}件の発展課題と${extraLessons.length}件の発展課題の解説を確認しました`);
  }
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
  console.log(`${TEMPLATE_IDS.length}件のプロジェクトのひな形を確認しました`);
  const hintEvals = loadHintEvals();
  console.log(`${hintEvals.examples.length}件のヒント相談の問題集の例を確認しました`);
  const errors = [
    ...checkLessonRefs(assignments, lessons),
    ...checkExtraLessonRefs(assignments, lessons),
    ...checkLessonFigures(lessons),
    ...checkMistakeRefs(banks, assignments),
    ...checkMistakeExamples(banks, assignments),
    ...checkPhases(phases),
    ...checkPhaseEvals(phases, evals),
    ...checkProjectTemplates(new Set(assignments.map((a) => a.id)), new Set(lessons.map((l) => l.id))),
    ...checkHintEvals(hintEvals, loadProjectTemplate("shift")),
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
  if (e instanceof HintEvalFileError) {
    console.error(`ヒント相談の問題集にエラーがあります: ${e.message}`);
    process.exit(1);
  }
  if (e instanceof ProjectGuideError) {
    console.error(`ひな形の道すじのファイルにエラーがあります: ${e.message}`);
    process.exit(1);
  }
  throw e;
}
