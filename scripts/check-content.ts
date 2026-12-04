import { checkLessonRefs, LessonFileError, lessonLengthWarnings, loadAllLessons } from "../src/lib/content/lesson";
import { AssignmentFileError, loadAllAssignments } from "../src/lib/content/load";

try {
  const assignments = loadAllAssignments();
  const lessons = loadAllLessons();
  console.log(`${assignments.length}件の課題を確認しました`);
  console.log(`${lessons.length}件の解説を確認しました`);
  for (const w of lessonLengthWarnings(lessons)) console.warn(`警告: ${w}`);
  const errors = checkLessonRefs(assignments, lessons);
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
  throw e;
}
