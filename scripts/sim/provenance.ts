import type { CommandRecord, SubmissionRecord } from "./state";

// supervisor（と main のセッション）だけが使う。学習者（AI）には見せない。
// 提出のコードの語と考察の用語が、その提出の前までの sim の出力に出ていたかを調べる（r2 の F3）。
// 出ていない語は、教材の外の知識かもしれない印。決めるのは監督（学習者の自分の情報や言葉もある）

const ASCII_WORD = /[A-Za-z_][A-Za-z0-9_-]*/g;
/** 全角のカタカナと長音の2文字以上。ひらがな・漢字・記号・中黒（・）は語にしない */
const KATAKANA_WORD = /[ァ-ヶー]{2,}/g;

/**
 * text の語を、重ならない小文字で、出てきた順に返す。英字の語と、katakana ならカタカナの語。
 * 1文字の英字（a、b、x など）は、どこにでも出るので数えない
 */
export function wordsOf(text: string, o: { katakana: boolean }): string[] {
  const found: { at: number; word: string }[] = [];
  for (const m of text.matchAll(ASCII_WORD)) if (m[0].length > 1) found.push({ at: m.index, word: m[0].toLowerCase() });
  if (o.katakana) for (const m of text.matchAll(KATAKANA_WORD)) found.push({ at: m.index, word: m[0] });
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.word))];
}

export interface ProvenanceMark {
  assignmentId: string;
  attempt: number;
  /** html・css・js の英字の語のうち、それまでの sim の出力に無かったもの */
  code: string[];
  /** 考察の英字とカタカナの語のうち、それまでの sim の出力に無かったもの */
  reflection: string[];
}

/**
 * 提出ごとに、ts がその提出より前の命令の output と、道具が入れたまちがい（injected の to。学習者が
 * 打ったものではない）の語を「出ていた語」とし、出ていない語に印を付ける。どちらも空の提出は返さない。
 * ts はどちらも toISOString の形なので、文字の順で比べる
 */
export function provenanceMarks(
  submissions: SubmissionRecord[],
  commands: CommandRecord[],
  /** mentor.jsonl の ts と hint。学習者が受け取った教材なので、その提出より前のものは「出ていた語」に入れる */
  hints: { ts: string; hint: string }[] = [],
): ProvenanceMark[] {
  return submissions.flatMap((s) => {
    const before = commands.filter((c) => c.ts < s.ts);
    const seenText = [
      ...before.flatMap((c) => [c.output ?? "", ...(c.injected ?? []).map((m) => m.to)]),
      ...hints.filter((h) => h.ts < s.ts).map((h) => h.hint),
    ].join("\n");
    const seen = new Set(wordsOf(seenText, { katakana: true }));
    const unseen = (words: string[]) => words.filter((w) => !seen.has(w));
    const code = unseen(wordsOf([s.html, s.css, s.js].map((t) => t ?? "").join("\n"), { katakana: false }));
    const reflection = unseen(wordsOf(s.reflection ?? "", { katakana: true }));
    return code.length || reflection.length ? [{ assignmentId: s.assignmentId, attempt: s.attempt, code, reflection }] : [];
  });
}
