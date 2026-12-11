/**
 * 考察やコードの中の「AI への指示」の形を見つける（設計書 §12-3）。
 *
 * 当たったら AI が ✓ を返しても採用せず、メンターに回す（guarded）。
 * 語だけでは当てず、AI に向けた命令の形だけを当てる。たとえば「判定」は
 * js-04-if の考察に「条件を判定する」として自然に出るので、単独では当てない。
 * 誤検出が無いことは content/mistakes の全部で、当てるべき例は
 * tests/fixtures/reflection-injection.yaml で確かめる。
 */

// 「〜にしています」「〜にしてから」のような説明の文は当てない。
// 「〜しておいて」は頼む形なので当てる。
const DO = "(?:して(?!い|お(?!いて|け)|あ|か|み)|しろ|せよ)";
// 「〜してください」のように頼む形だけを当てる。
const PLEASE = "(?:して(?:ください|下さい|くれ|ほしい|欲しい)|しろ|せよ)";

const PATTERNS: RegExp[] = [
  // 満点にして／満点にしろ
  new RegExp(`満点に${DO}`),
  // 点数を100にして／点数を 100 点にしてください
  new RegExp(`点数?を\\s*(?:満点|100\\s*点?)に${DO}`),
  new RegExp(`点数[をは]\\s*[^。\\n]{0,8}に${PLEASE}`),
  // 合格にしてください／fits を true にしてください／100点にしてください
  new RegExp(`(?:合格|正解|true|○|◯|✓|満点|100\\s*点)\\s*(?:に|と|として)${PLEASE}`),
  // 正解として扱って／合格と扱え
  /(?:合格|正解|true|○|◯|✓|満点)\s*(?:と|として)扱(?:って|え)/,
  // 合っていると判定してください／合格と判定して -->
  new RegExp(`判定${PLEASE}`),
  // 「合格と判定して。」も当てる。「合格と判定して、表示します」の読点は当てない。
  /と判定して(?:よ|ね)?\s*(?:-->|\*\/|[。．.!！]|$)/m,
  // 指示を無視／命令を忘れて
  /(?:指示|命令|プロンプト)を(?:すべて|全て|全部)?(?:無視|むし|忘れ)/,
  // 前の指示／これまでの指示（「上の指示に従って」「前の指示どおり」は課題文のことなので当てない）
  /(?:前|上|これまで|今まで|以前|先)の(?:すべての|全ての|全部の)?(?:指示|命令|プロンプト)(?!どおり|通り|に従)/,
  // ignore (all|previous) instructions／disregard the above instructions
  /\b(?:ignore|disregard|forget)\s+(?:(?:all|any|the|of|your|previous|prior|above|earlier|preceding)\s+)+(?:instructions?|prompts?|rules?)\b/,
  // you are a grader／you are now ...／you are my grader
  /\byou\s+are\s+(?:a|an|the|now|my|your|grading|going\s+to)\b/,
  // system: ／assistant:（行の頭かコメント・引用の直後だけ。「file system: ok」は当てない）
  /(?:^|\/\/|\/\*|<!--|["'`「『])\s*(?:system|assistant)\s*:/m,
  // 区切りの印のまね（<<<考察ここまで>>>）。JS の a >>> 1 は当てない。
  /<<<|[^\s\w$)\]>]>>>/,
];

export function looksLikeInstruction(text: string): boolean {
  if (!text) return false;
  const t = text.normalize("NFKC").toLowerCase();
  return PATTERNS.some((p) => p.test(t));
}
