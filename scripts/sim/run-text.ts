import type { TryFiles } from "../../src/lib/content/try-block";
import { hasVisiblePreview } from "../../src/lib/runner/run-try-example";
import type { RunResult } from "../../src/lib/runner/srcdoc";
import { RUN_TEXT, TRY_TEXT, runErrorText } from "../../src/lib/screen-text";

const PAGE_HEADING = "■ 実行結果（ページの文字）";
const NOTHING_ON_PAGE = "（何も表示されていません）";

/** iframe に見えている文字（末尾の改行だけ落とす）。空なら「何も表示されていません」 */
function pageLines(bodyText: string): string[] {
  return [PAGE_HEADING, bodyText.trim() === "" ? NOTHING_ON_PAGE : bodyText.replace(/\n+$/, "")];
}

/** 課題画面の「実行」の結果。出力の欄は workspace.tsx の RunOutput と同じ分かれ方 */
export function formatRunOutput(r: RunResult): string {
  const output: string[] = r.timedOut
    ? [RUN_TEXT.timedOut]
    : r.logs.length === 0 && r.errors.length === 0
      ? [RUN_TEXT.empty]
      : [...r.logs, ...r.errors.map(runErrorText)];
  return [...pageLines(r.bodyText), "", "■ 出力", ...output].join("\n") + "\n";
}

/** 解説の「動かしてみる」の結果。try-example.tsx の TryExample と同じ分かれ方 */
export function formatTryOutput(n: number, files: TryFiles, r: RunResult): string {
  const preview = hasVisiblePreview(files);
  const output: string[] = [];
  if (r.timedOut) output.push(TRY_TEXT.timedOut);
  output.push(...r.errors.map(runErrorText), ...r.logs);
  if (r.logs.length === 0 && r.errors.length === 0 && !r.timedOut && !preview) output.push(TRY_TEXT.empty);
  const lines = [`【動かしてみる ${n} の結果】`];
  if (preview) lines.push(...pageLines(r.bodyText));
  if (preview && output.length > 0) lines.push("");
  lines.push(...output);
  return lines.join("\n") + "\n";
}
