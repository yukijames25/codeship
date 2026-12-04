import type { Assignment } from "../../src/lib/content/schema";
import { writeInLabel, writeTabsOf } from "../../src/lib/course";
import type { GradeResult } from "../../src/lib/grading/grade";
import { JUDGMENT_LABEL, dayHeading, judgmentText, scoreLabel } from "../../src/lib/screen-text";
import type { SimContent } from "./content";
import { codeFrame, markdownToText } from "./lesson-text";

const FILE_NAMES = { html: "html", css: "css", js: "js" } as const;

/** 書くファイルの名前を「html」「html と css」「html、css と js」のようにつなぐ */
function fileList(tabs: readonly (keyof typeof FILE_NAMES)[]): string {
  const names = tabs.map((k) => FILE_NAMES[k]);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join("、")} と ${names[names.length - 1]}`;
}

/** 課題の画面（/assignments/<id>）を、画面と同じ順で文字にする */
export function formatAssignment(a: Assignment, content: SimContent): string {
  const lesson = content.lessons.find((l) => l.id === a.lesson);
  const tabs = writeTabsOf(a);
  const lines: string[] = [
    dayHeading(a.day, "course"),
    a.title,
    "",
    `書く場所: ${writeInLabel(tabs)}　→ フォルダ ${a.id} の中の ${fileList(tabs)} に書きます`,
  ];
  if (lesson) lines.push(`わからなくなったら → 解説『${lesson.title}』を読み直す（sim lesson ${lesson.id}）`);
  lines.push("", "■ 課題", markdownToText(a.statement), "", `■ 採点基準（${a.points}点満点）`);
  for (const c of a.criteria) lines.push(`・${c.condition}　-${c.deduct}点`);
  lines.push("", `■ 考察：${a.reflectionPrompt}　→ フォルダ ${a.id} の中の reflection.txt に書きます`);
  const starters = (["html", "css", "js"] as const).filter((k) => a.starter[k] !== "");
  if (starters.length > 0) {
    lines.push("", "■ 最初のコード");
    for (const k of starters) lines.push(`▼ ${k}`, codeFrame(a.starter[k]));
  }
  return lines.join("\n") + "\n";
}

/** sim assignment の出力の最後の行。書いたあとに打つ run の命令（フォルダは課題の名前） */
export function runHintLine(id: string): string {
  return `書いたら、次の命令で動かします: sim run ${id} ${id}\n`;
}

/** 提出の結果。1行目は点数、そのあとに判定を1つずつ */
export function formatResult(r: GradeResult): string {
  const lines = [scoreLabel(r)];
  for (const j of r.judgments) {
    lines.push(`${JUDGMENT_LABEL[j.status]}　${judgmentText(j)}${j.status === "violated" ? `　-${j.deduct}点` : ""}`);
    if (j.status === "violated") {
      lines.push(`    ${j.explain}`);
      if (j.note) lines.push(`    ${j.note}`);
    }
  }
  return lines.join("\n") + "\n";
}
