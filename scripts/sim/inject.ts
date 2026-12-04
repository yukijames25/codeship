/**
 * 学習者のまちがいを、道具で決まった規則で入れる。ime のペルソナ（日本語入力のまま打ってしまう人）の全角と、
 * 全ペルソナのうっかり（下の injectSlip）の2つ。
 * 指示文だけでは、学習者は全角を打たなかった（r1）ので、sim run の前にファイルを変える（submit では変えない）。
 *
 * ime の全角の規則:
 * - 課題の最初のコード（starter）の行と、まったく同じ行は変えない。学習者が打っていない文だから。
 * - 日本語の文字（ひらがな・カタカナ・漢字・全角の句読点）のすぐあとに来る、IME_TARGETS の半角の記号を、
 *   対応する全角にする。判定は変える前の文で行い、入れた全角のあとは日本語のあととみなさない（連鎖しない）。
 *   そのため、同じ種と記憶で二度かけても、二度目は何も変えない（run を2回続けても、2回目は中身が変わらない）。
 * - 変えるかどうかは、場所ごとに 1/2。種（ペルソナ・課題・提出の回数）と場所の名前から決まる疑似乱数で決める。
 * - 前に変えて、いま半角に戻っている場所は、学習者が直した場所。もう変えない。
 *
 * 場所の名前は「ファイル:前の文字+記号#何番目」。何番目かは、そのファイルで同じ前の文字のあとに
 * その記号（半角でも全角でも）が来た回数で数える。全角にしても番号がずれない。
 */

export const IME_PERSONA = "ime";

/** 同じ課題でまちがいを入れる提出の回数。3回目からは入れない（直し方を学べたとみなす） */
export const MISTAKE_ATTEMPTS = 2;

/** 半角 → 日本語入力のときに出る全角。" は IME が出す ”（解説「全角と半角」と同じ） */
export const IME_TARGETS: Readonly<Record<string, string>> = {
  "(": "（",
  ")": "）",
  ";": "；",
  ":": "：",
  '"': "”",
  "/": "／",
  "<": "＜",
  ">": "＞",
  "{": "｛",
  "}": "｝",
  " ": "　",
};

const TO_HALF: Record<string, string> = Object.fromEntries(
  Object.entries(IME_TARGETS).map(([half, full]) => [full, half]),
);

const JAPANESE =
  /[、-〿぀-ゟ゠-ヿㇰ-ㇿ㐀-䶿一-鿿豈-﫿！-｠｡-ﾟ]/u;

/** 日本語の文字か。入れる全角（（ ） ； など）と全角の空白は数えない（連鎖させないため） */
function isJapanese(c: string | undefined): boolean {
  return c !== undefined && !(c in TO_HALF) && JAPANESE.test(c);
}

export const MISTAKE_FILES = ["html", "css", "js"] as const;
export type MistakeFile = (typeof MISTAKE_FILES)[number];
export type MistakeFiles = Record<MistakeFile, string>;

/** 課題ごとに覚えておく、場所の名前 */
export interface MistakeMemory {
  /** 前に全角にした場所 */
  injected: string[];
  /** 学習者が半角に直した場所。もう変えない */
  fixed: string[];
}

/** commands.jsonl に残す、入れたまちがい1つ */
export interface InjectedMistake {
  file: MistakeFile;
  /** 1 から */
  line: number;
  key: string;
  from: string;
  to: string;
}

export interface InjectionResult {
  files: MistakeFiles;
  injected: InjectedMistake[];
  /** 今回、学習者が直したとわかった場所 */
  fixed: string[];
}

/** 種の文字列。ペルソナ・課題・その課題の何回目の提出か */
export function mistakeSeed(persona: string, assignmentId: string, attempt: number): string {
  return `${persona}\u0000${assignmentId}\u0000${attempt}`;
}

/** xmur3: 文字列から 32 bit の種を作る */
function xmur3(s: string): () => number {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

/** mulberry32: 0 以上 1 未満の数を返す */
function mulberry32(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** その場所を変えるか（1/2）。種と場所の名前だけで決まる */
function coinFlip(seed: string, key: string): boolean {
  return mulberry32(xmur3(`${seed}\u0000${key}`)())() < 0.5;
}

const NO_STARTER: MistakeFiles = { html: "", css: "", js: "" };

/** 行の比べ方。行末の \r は無視する */
const splitLines = (s: string) => s.split("\n").map((l) => l.replace(/\r$/, ""));

/**
 * starter: 課題の最初のコード。これと同じ行（同じファイルのどこかの行と、1文字も違わない行）には入れない。
 * 前に入れて学習者が直した場所を「直した」と数えるのは、starter の行でも同じ。
 */
export function injectImeMistakes(
  files: MistakeFiles,
  seed: string,
  memory: MistakeMemory,
  starter: MistakeFiles = NO_STARTER,
): InjectionResult {
  const out: MistakeFiles = { html: files.html, css: files.css, js: files.js };
  const injected: InjectedMistake[] = [];
  const fixed: string[] = [];
  for (const file of MISTAKE_FILES) {
    const starterLines = new Set(splitLines(starter[file]));
    const lines = splitLines(files[file]);
    const chars = Array.from(files[file]);
    const seen = new Map<string, number>();
    let line = 1;
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      const prev = chars[i - 1];
      if (c === "\n") line++;
      const half = c in IME_TARGETS ? c : TO_HALF[c];
      if (half === undefined || !isJapanese(prev)) continue;
      const pair = prev + half;
      const n = seen.get(pair) ?? 0;
      seen.set(pair, n + 1);
      if (c !== half) continue; // もう全角
      const key = `${file}:${pair}#${n}`;
      if (memory.fixed.includes(key)) continue;
      if (memory.injected.includes(key)) {
        fixed.push(key);
        continue;
      }
      if (starterLines.has(lines[line - 1])) continue; // 学習者が打っていない行
      if (!coinFlip(seed, key)) continue;
      chars[i] = IME_TARGETS[half];
      injected.push({ file, line, key, from: half, to: chars[i] });
    }
    out[file] = chars.join("");
  }
  return { files: out, injected, fixed };
}

/*
 * ime の CSS: css の半角の : と ; を、課題ごとに1つだけ全角（： ；）にする。
 * 上の全角は日本語のすぐあとにしか入らず、CSS はほとんど英語なので、見える場所にしか入らない。それを補う。
 *
 * 規則:
 * - 候補は css の半角の : と ;（starter と同じ行は除く）。
 * - 課題が当たりか（1/2）は、ペルソナと課題だけで決まり、提出の回数では変わらない。当たりの課題だけに入れる。
 * - 入れる場所は、種（ペルソナ・課題・提出の回数）から決まる疑似乱数で、候補から1つ選ぶ。
 * - 記憶に ime-css の名前があれば、新しくは入れない。その場所が半角に戻っていれば、学習者が直したとみなして fixed にする。
 *
 * 場所の名前は「css:ime-css#n」。n は、css の中の : ； ; ： を、半角・全角を問わず前から数えた番号。
 */

export const IME_CSS_KIND = "ime-css";
const IME_CSS_PREFIX = `css:${IME_CSS_KIND}#`;
const CSS_MARKS: Readonly<Record<string, string>> = { ":": "：", ";": "；" };
const CSS_MARK_CHARS = new Set([":", "：", ";", "；"]);

export function injectImeCss(
  files: MistakeFiles,
  persona: string,
  assignmentId: string,
  attempt: number,
  memory: MistakeMemory,
  starter: MistakeFiles = NO_STARTER,
): InjectionResult {
  const none: InjectionResult = { files, injected: [], fixed: [] };
  const chars = Array.from(files.css);
  const marks: { at: number; n: number }[] = [];
  for (let i = 0; i < chars.length; i++) if (CSS_MARK_CHARS.has(chars[i])) marks.push({ at: i, n: marks.length });

  const before = memory.injected.filter((k) => k.startsWith(IME_CSS_PREFIX));
  if (before.length > 0) {
    const fixed = before.filter((key) => {
      const mark = marks[Number(key.slice(IME_CSS_PREFIX.length))];
      return mark !== undefined && chars[mark.at] in CSS_MARKS && !memory.fixed.includes(key);
    });
    return { ...none, fixed };
  }
  if (attempt > MISTAKE_ATTEMPTS) return none;
  if (!coinFlip(`${persona}\u0000${assignmentId}`, IME_CSS_KIND)) return none;

  const starterLines = new Set(splitLines(starter.css));
  const lines = splitLines(files.css);
  const candidates: { at: number; n: number; line: number }[] = [];
  let line = 1;
  let next = 0;
  for (let i = 0; i < chars.length; i++) {
    if (marks[next]?.at === i) {
      if (chars[i] in CSS_MARKS && !starterLines.has(lines[line - 1])) candidates.push({ at: i, n: marks[next].n, line });
      next++;
    }
    if (chars[i] === "\n") line++;
  }
  if (candidates.length === 0) return none;
  const pick = candidates[Math.floor(mulberry32(xmur3(mistakeSeed(persona, assignmentId, attempt))())() * candidates.length)];
  const from = chars[pick.at];
  chars[pick.at] = CSS_MARKS[from];
  return {
    files: { ...files, css: chars.join("") },
    injected: [{ file: "css", line: pick.line, key: `${IME_CSS_PREFIX}${pick.n}`, from, to: CSS_MARKS[from] }],
    fixed: [],
  };
}

/*
 * 全ペルソナの「うっかり」: 見えにくい打ちまちがいを、課題ごとに1つだけ入れる（r2 で学習者が強すぎたため）。
 *
 * 規則:
 * - 候補は html・css・js。課題の最初のコード（starter）と同じ行の候補は除く。
 * - js の候補があるときは js の候補だけから選ぶ。種から決まる疑似乱数を2つ取り、1つ目で種類を等しい確率で選び、
 *   2つ目でその種類の候補（ファイルと位置の順）の中から位置を選ぶ。
 * - 変えたあとの行が、ファイルのほかの行と同じになる候補は除く（直したかを見分けられないため）。
 * - 記憶（SlipMemory）があれば、もう入れない。変えた行（after）がファイルに無くなっていたら、
 *   学習者が直したとみなして fixed にする。
 *
 * 場所の名前は「ファイル:種類#何番目」。何番目かは、そのファイルでその種類の候補（starter の行も数える）の順。
 */

export const SLIP_KINDS = [
  "css-drop-brace",
  "css-drop-semicolon",
  "html-drop-slash",
  "html-h1-hl",
  "html-ideographic-space",
  "js-drop-paren",
  "js-off-by-one",
] as const;
export type SlipKind = (typeof SLIP_KINDS)[number];

/** 課題ごとに覚えておく、入れたうっかり */
export interface SlipMemory {
  kind: SlipKind;
  file: MistakeFile;
  key: string;
  /** 変えたあとの行。ファイルのどの行とも同じでなくなったら、学習者が直した */
  after: string;
  fixed: boolean;
}

export interface SlipResult {
  files: MistakeFiles;
  /** 今回入れたうっかり。入れなければ null */
  injected: InjectedMistake | null;
  /** 入れたあと（か、前から）の記憶。まだ一度も入れていなければ null */
  memory: SlipMemory | null;
}

/** うっかりの場所の名前か（ime の名前は「ファイル:日本語の文字+記号#n」なので、まちがえない） */
export function isSlipKey(key: string): boolean {
  const m = /^(html|css|js):([a-z0-9-]+)#[0-9]+$/.exec(key);
  return m !== null && (SLIP_KINDS as readonly string[]).includes(m[2]);
}

interface SlipEdit {
  kind: SlipKind;
  /** 変える位置（文字列の添字） */
  at: number;
  /** at から消す文字の数 */
  remove: number;
  insert: string;
}

const DROP_SLASH_TAGS = /<\/(?:h[1-6]|li|ul|ol|a|span|div|button)(?=[\s>])/gi;

/**
 * js の行のコード部分（最初の // より前。// で始まる行は空）。
 * 文字列の中の // （URL など）では早く切れるが、この教材の JS では起きないので、見ないことにする。
 */
function jsCodePart(line: string): string {
  if (line.trimStart().startsWith("//")) return "";
  const at = line.indexOf("//");
  return at < 0 ? line : line.slice(0, at);
}

/** そのファイルの、種類ごとの候補（starter の行も含む）。種類の中では位置の順 */
function slipEdits(file: MistakeFile, text: string): SlipEdit[] {
  const out: SlipEdit[] = [];
  if (file === "css") {
    for (let i = 0; i < text.length; i++) {
      // ファイルで最後の }（あとに空白しか無い）は、Chromium が閉じてくれて何も変わらないので除く
      if (text[i] === "}" && text.slice(i + 1).trim() !== "") out.push({ kind: "css-drop-brace", at: i, remove: 1, insert: "" });
    }
    for (const m of text.matchAll(/;(?=\s*[^\s}])/g)) out.push({ kind: "css-drop-semicolon", at: m.index, remove: 1, insert: "" });
  } else if (file === "html") {
    // </p> は見え方がほぼ変わらないので除く
    for (const m of text.matchAll(DROP_SLASH_TAGS)) out.push({ kind: "html-drop-slash", at: m.index + 1, remove: 1, insert: "" });
    for (const m of text.matchAll(/<h1(?=[\s>])/gi)) out.push({ kind: "html-h1-hl", at: m.index + 2, remove: 1, insert: "l" });
    for (const m of text.matchAll(/<[a-z][a-z0-9-]*([ >])/gi)) {
      const at = m.index + m[0].length - 1;
      out.push(
        m[1] === " "
          ? { kind: "html-ideographic-space", at, remove: 1, insert: "　" }
          : { kind: "html-ideographic-space", at, remove: 0, insert: "　" },
      );
    }
  } else if (file === "js") {
    let start = 0;
    for (const line of text.split("\n")) {
      const code = jsCodePart(line);
      // console.log( の行の、コード部分の最後の ) を消す（1行に1候補）
      if (code.includes("console.log(")) {
        const close = code.lastIndexOf(")");
        if (close >= 0) out.push({ kind: "js-drop-paren", at: start + close, remove: 1, insert: "" });
      }
      // for ( の見出し（for ( から対応する ) まで）の <= の = を消して < にする
      const open = code.indexOf("for (");
      if (open >= 0) {
        let depth = 0;
        let end = code.length;
        for (let i = open + 4; i < code.length; i++) {
          if (code[i] === "(") depth++;
          else if (code[i] === ")" && --depth === 0) {
            end = i;
            break;
          }
        }
        for (const m of code.slice(open, end).matchAll(/<=/g)) out.push({ kind: "js-off-by-one", at: start + open + m.index + 1, remove: 1, insert: "" });
      }
      start += line.length + 1;
    }
  }
  return out;
}

const applySlip = (text: string, edit: SlipEdit) => text.slice(0, edit.at) + edit.insert + text.slice(edit.at + edit.remove);

const SLIP_FILES = ["html", "css", "js"] as const satisfies readonly MistakeFile[];

/**
 * うっかりを1つ入れる。memory は、この課題で前に入れたうっかり（無ければ null）。
 * starter: 課題の最初のコード。これと同じ行には入れない。
 */
export function injectSlip(
  files: MistakeFiles,
  seed: string,
  memory: SlipMemory | null,
  starter: MistakeFiles = NO_STARTER,
): SlipResult {
  if (memory !== null) {
    const kept = memory.fixed || splitLines(files[memory.file]).includes(memory.after);
    return { files, injected: null, memory: kept ? memory : { ...memory, fixed: true } };
  }
  const candidates: { file: MistakeFile; key: string; edit: SlipEdit; line: number }[] = [];
  for (const file of SLIP_FILES) {
    const text = files[file];
    const lines = splitLines(text);
    const starterLines = new Set(splitLines(starter[file]));
    const counts = new Map<SlipKind, number>();
    const named = slipEdits(file, text).map((edit) => {
      const n = counts.get(edit.kind) ?? 0;
      counts.set(edit.kind, n + 1);
      return { edit, key: `${file}:${edit.kind}#${n}` };
    });
    named.sort((a, b) => a.edit.at - b.edit.at);
    for (const { edit, key } of named) {
      const line = text.slice(0, edit.at).split("\n").length;
      if (starterLines.has(lines[line - 1])) continue; // 学習者が打っていない行
      // 変えたあとの行が、ほかの行（空の行、開始タグだけの行など）と同じなら、直したかを見分けられないので除く
      const after = splitLines(applySlip(text, edit));
      if (after.filter((l) => l === after[line - 1]).length > 1) continue;
      candidates.push({ file, key, edit, line });
    }
  }
  if (candidates.length === 0) return { files, injected: null, memory: null };
  // js の候補があるときは js の種類だけから、種類を等しい確率で1つ選び、その種類の中で位置を選ぶ
  // （行の数が多い種類に偏らない。乱数は種から2つ取る）
  const pool = candidates.some((c) => c.file === "js") ? candidates.filter((c) => c.file === "js") : candidates;
  const kinds = SLIP_KINDS.filter((k) => pool.some((c) => c.edit.kind === k));
  const rand = mulberry32(xmur3(seed)());
  const kind = kinds[Math.floor(rand() * kinds.length)];
  const ofKind = pool.filter((c) => c.edit.kind === kind);
  const pick = ofKind[Math.floor(rand() * ofKind.length)];
  const { file, key, edit, line } = pick;
  const text = files[file];
  const changed = applySlip(text, edit);
  const from = splitLines(text)[line - 1];
  const to = splitLines(changed)[line - 1];
  return {
    files: { ...files, [file]: changed },
    injected: { file, line, key, from, to },
    memory: { kind: edit.kind, file, key, after: to, fixed: false },
  };
}

/**
 * 入れたまちがいを、text（file の中身）から取り除く。あとに入れたものから戻す。
 * 入れた印だけを戻す（学習者が自分で打った全角は戻さない）。入れた印が見つからなければ、戻さない。
 * - うっかり（isSlipKey）: 記録の行（line）を to から from に戻す。to が空（`}` だけの行を消した）でもよい。
 *   行の位置がずれていて、to が空でなければ、to と同じ最初の行を戻す。
 * - ime の CSS（css:ime-css#n）: css の : ； ; ： を前から数えた n 番目が to のとき、from に戻す。
 * - ime の全角（file:前の文字+記号#n）: その前の文字のあとに来る記号（半角・全角）の n 番目が to のとき、from に戻す。
 */
export function undoInjections(text: string, file: MistakeFile, injected: InjectedMistake[]): string {
  let out = text;
  for (const m of [...injected].reverse()) {
    if (m.file !== file) continue;
    if (isSlipKey(m.key)) {
      const lines = out.split("\n");
      const same = (l: string | undefined) => l !== undefined && l.replace(/\r$/, "") === m.to;
      const i = same(lines[m.line - 1]) ? m.line - 1 : m.to.trim() === "" ? -1 : lines.findIndex(same);
      if (i >= 0) lines[i] = m.from + (lines[i].endsWith("\r") ? "\r" : "");
      out = lines.join("\n");
      continue;
    }
    const chars = Array.from(out);
    const n = Number(m.key.slice(m.key.lastIndexOf("#") + 1));
    let at = -1;
    if (m.key.startsWith(IME_CSS_PREFIX)) {
      let count = 0;
      for (let i = 0; i < chars.length && at < 0; i++) {
        if (CSS_MARK_CHARS.has(chars[i]) && count++ === n) at = i;
      }
    } else {
      const pair = m.key.slice(file.length + 1, m.key.lastIndexOf("#"));
      const prev = pair.slice(0, pair.length - m.from.length);
      let count = 0;
      for (let i = 1; i < chars.length && at < 0; i++) {
        if (chars[i - 1] === prev && (chars[i] === m.from || chars[i] === m.to) && count++ === n) at = i;
      }
    }
    if (at >= 0 && chars[at] === m.to) {
      chars[at] = m.from;
      out = chars.join("");
    }
  }
  return out;
}
