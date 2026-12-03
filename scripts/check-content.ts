import { AssignmentFileError, loadAllAssignments } from "../src/lib/content/load";

try {
  const list = loadAllAssignments();
  console.log(`${list.length}件の課題を確認しました`);
} catch (e) {
  if (e instanceof AssignmentFileError) {
    console.error(`課題ファイルにエラーがあります: ${e.message}`);
    process.exit(1);
  }
  throw e;
}
