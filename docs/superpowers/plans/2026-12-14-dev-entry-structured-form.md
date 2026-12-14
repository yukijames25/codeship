# 開発期の入口と、項目ごとに書く企画の欄 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** (1) 基礎期の課題を出し終えたら、ホームのいちばん上に主ボタン「開発期へ進む →」を出す（途中は下の欄に副ボタン）。(2) 企画〜振り返りの書く欄を、ひな形の見出し・項目ごとの欄にする。保存する本文は今と同じ Markdown に組み立てるので、DB・AI・メンター・「今日やること」は変えない。

**Architecture:** ひな形の文字列から形（`TemplateShape`）を読み、本文 ⇄ 欄の値を純関数で行き来する（`src/lib/phases/structured.ts`）。書く欄の「正」は今までどおり reducer の `body`（文字列 1 つ）で、欄を変えるたびに `fieldsToBody` で本文を作り直し、今の `change` と同じ道（下書き・変更の印・保存・レビュー）を通す。分けられない本文は今の textarea（まとめて書く）で開く。分けたあと組み立て直して学習者の文（`learnerText`）が 1 つでも違えば分けない、を安全網にする。

**Tech Stack:** Next.js 16 App Router（クライアントコンポーネント・`Link`）、React 19（`useReducer`・`useId`）、Vitest（`react-dom/server` の `renderToStaticMarkup`。testing-library・jsdom は無い）、Playwright（`--trace off`）。

**Spec:** `docs/superpowers/specs/2026-12-14-dev-entry-structured-form-design.md`（§番号はこの設計書のもの。各タスクの前に該当 § を必ず読む）。

## Global Constraints

- 作業は worktree `/home/user/codeship/.claude/worktrees/devform`（ブランチ `claude/dev-entry-structured-form-1797215960`）の中だけ。`node_modules` はシンボリックリンクなので**コミットしない**（`git add` はファイルを名指しする）。
- **DB・migration を変えない**。既存の migration を触らない。新しい環境変数・有料サービスを足さない。iframe の sandbox は触らない。
- `content/**` を書きかえない（ひな形も評価の問題集も）。
- 関係ないファイルを触らない（§11 の「直さない」の一覧）。
- Next.js 16 はこれまでと違う。`Link` とクライアントコンポーネントを書く前に `node_modules/next/dist/docs/app/api-reference/components/link.md` と `node_modules/next/dist/docs/app/getting-started/server-and-client-components.md` を読む（`AGENTS.md`）。
- 画面の文はやさしい日本語（です・ます。今の画面の言い方に合わせる）。文は設計書 §10 のとおり。
- コードとドキュメントにモデルの名前を書かない。
- `tests/unit/wording-consistency.test.ts` は `src/app`・`src/lib` の文字（コメントも）を見る。ページの読みこみ直しは「読みこみ直す」と書く（「再読み込み」「読み込み直」は落ちる）。待ちの表示は「保存しています…」、「キャンセル」は使わない。
- `src/lib/phases/structured.ts`・`structured-values.ts` はクライアントにも束ねられる。`@/lib/content/phase`（`node:fs` を使う）と `@/lib/development` を **値として** import しない（型だけなら `import type`）。
- 検証コマンドはこれだけ: `npx tsc --noEmit` ／ `npx vitest run tests/unit`（タスクの途中は対象のファイルだけでよい） ／ `npm run -s content:check` ／ `timeout 60 npx eslint <変えたファイル>`。**リポジトリ全体の eslint は流さない**。Playwright は `--trace off` だけ、`playwright install` はしない。
- コミットのメッセージは日本語。末尾に次の 2 行。push しない。

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_019E2Xz9RNFCveFSuYjN1S3H
```

## Review Focus

1. **文を失わない**: どの本文でも、開く → 欄を触る → 保存 で `learnerText` が変わらない。分けられない本文は必ずまとめて書く形で開く。→ Task 4・5（全ひな形・全評価例・崩れた本文）。
2. **組み立ての往復が 1 字も変わらない**: `fieldsToBody(bodyToFields(fieldsToBody(v)).values) === fieldsToBody(v)`。→ Task 3・5。
3. **何も変えていないのに「保存していない変更」が出ない**（D6）。→ Task 8。
4. **タスク分解の表が「今日やること」で読める**: 組み立てた本文を `parseTaskTable` に通す。→ Task 3。
5. **下書きの復元**: 復元した本文で書き方を決め直す。→ Task 8・10。
6. **ホームの入口**: 全部出した → 上に主ボタンだけ、未提出あり → 下に副ボタンだけ。開発期の人には出ない。→ Task 11。

---

## ファイルの地図

| ファイル | 役割 | タスク |
|---|---|---|
| `src/lib/markdown-table.ts`（新） | `splitTableRow`・`isAlignRow`（`development-today.ts` から移す） | 1 |
| `src/lib/development-today.ts` | 上を import する（振る舞いは同じ） | 1 |
| `src/lib/phases/structured.ts`（新） | 型・`parseTemplate`・`emptyValues`・`fieldsToBody`・`learnerText`・`bodyToFields`・`blankAriaLabel`・`headingKey` | 2〜5 |
| `src/lib/phases/structured-values.ts`（新） | 値を変える純関数 | 6 |
| `src/lib/content/phase.ts` | `checkPhases` にひな形の形の確かめを足す | 7 |
| `src/app/development/[phase]/phase-editor.tsx` | reducer の `view`・切りかえ・`formBody`・`openEditorView` | 8・10 |
| `src/app/development/[phase]/structured-form.tsx`（新） | 項目ごとの欄（見た目だけ） | 9 |
| `src/app/enter-development.tsx`（新）・`src/app/page.tsx` | 入口のボタン | 11 |
| `tests/unit/markdown-table.test.ts`（新） | 1 |
| `tests/unit/phases/structured-template.test.ts`（新） | 2 |
| `tests/unit/phases/structured-assemble.test.ts`（新） | 3 |
| `tests/unit/phases/structured-learner-text.test.ts`（新） | 4 |
| `tests/unit/phases/structured-open.test.ts`（新） | 5 |
| `tests/unit/phases/structured-values.test.ts`（新） | 6 |
| `tests/unit/content/phase.test.ts` | 7 |
| `tests/unit/phase-editor.test.tsx` | 8・10 |
| `tests/unit/structured-form.test.tsx`（新） | 9 |
| `tests/unit/enter-development.test.tsx`（新） | 11 |
| `tests/browser/development.spec.ts` | 12 |

直さない: `src/app/development/actions.ts`・`load-development.ts`・`[phase]/page.tsx`・`version-list.tsx`・`review-view.tsx`・`phase-hint.tsx`・`src/lib/phase-draft.ts`・`src/app/development/start/*`・メンターの画面・`content/**`・`supabase/**`。

## 進め方（波）

| 波 | タスク | 先に要るもの |
|---|---|---|
| 1 | 1, 11 | なし（11 は独立。先に出してよい） |
| 2 | 2 | 1 |
| 3 | 3, 4 | 2 |
| 4 | 5, 6 | 3・4（6 は 2） |
| 5 | 7, 8 | 5（8 は 6 も） |
| 6 | 9 | 6・8 |
| 7 | 10 | 8・9 |
| 8 | 12, 13 | 10・11 |

同じファイルに触るもの: `structured.ts` は 2→3→4→5 の順に書き足す。`phase-editor.tsx` と `tests/unit/phase-editor.test.tsx` は 8→10。

---

## Task 1: 表の読み方を 1 か所にする

**Files:** Create `src/lib/markdown-table.ts`, `tests/unit/markdown-table.test.ts`; Modify `src/lib/development-today.ts`

- [ ] **Step 1: テストを書く**（`tests/unit/markdown-table.test.ts`）

```ts
import { describe, expect, it } from "vitest";
import { isAlignRow, splitTableRow } from "@/lib/markdown-table";

describe("splitTableRow", () => {
  it("両端の | の外を落とし、セルの前後の空白を取る", () => {
    expect(splitTableRow("| 1日目 | 試作: |  |")).toEqual(["1日目", "試作:", ""]);
  });
  it("\\| はセルの中の | に戻す", () => {
    expect(splitTableRow("| a \\| b | c |")).toEqual(["a | b", "c"]);
  });
  it("全角の ｜ も区切りにする", () => {
    expect(splitTableRow("｜1日目｜やる｜分かる｜")).toEqual(["1日目", "やる", "分かる"]);
  });
  it("| が無い行は null", () => {
    expect(splitTableRow("残り日数: 3 日")).toBeNull();
  });
});

describe("isAlignRow", () => {
  it("区切り行を見分ける", () => {
    expect(isAlignRow(splitTableRow("|---|:---:|---:|")!)).toBe(true);
    expect(isAlignRow(["1日目", "x", ""])).toBe(false);
  });
});
```

- [ ] **Step 2:** `npx vitest run tests/unit/markdown-table.test.ts` → import できずに落ちる。
- [ ] **Step 3:** `development-today.ts` の `splitRow`（と `ALIGN_CELL`・`isAlignRow`）をそのまま `src/lib/markdown-table.ts` に移し、`export function splitTableRow(line: string): string[] | null` と `export function isAlignRow(cells: string[]): boolean` にする。`development-today.ts` はそれを import する（中身は変えない）。
- [ ] **Step 4:** `npx vitest run tests/unit/markdown-table.test.ts tests/unit/development-today.test.tsx tests/unit/development.test.ts` → すべて通る（`parseTaskTable` の今のテストが変わらず通ること）。
- [ ] **Step 5:** `npx tsc --noEmit`、`timeout 60 npx eslint src/lib/markdown-table.ts src/lib/development-today.ts tests/unit/markdown-table.test.ts`。

---

## Task 2: ひな形を読む（`parseTemplate`）

**Files:** Create `src/lib/phases/structured.ts`, `tests/unit/phases/structured-template.test.ts`

設計書 §4 を読む。

- [ ] **Step 1: 型と関数の形**（この形で書く。`node:fs`・React を import しない）

```ts
export class TemplateShapeError extends Error {}

export type Part =
  | { kind: "text"; key: string; hint: string | null }
  | { kind: "item"; key: string; label: string }
  | { kind: "list"; key: string; ordered: boolean; label: string | null; example: string | null }
  | { kind: "blanks"; key: string; line: string; pieces: string[] } // pieces.length = ○の数 + 1
  | { kind: "fixed"; line: string }
  | { kind: "table"; key: string; header: string[]; separator: string; seed: string[][] };

export interface Container { key: string; heading: string; parts: Part[] }
export interface RepeatGroup {
  key: string;           // "s1.r"
  placeholder: string;   // "（画面{n}の名前）" か "（しまうものの名前）"
  nameLabel: string;     // "画面の名前" / "使う人" / "しまうものの名前"
  minEntries: number;    // ひな形の中の数
  parts: Part[];         // 鍵は "p0" から（文・項目・一覧だけ）
}
export interface Section extends Container {
  headingPieces: string[] | null; // ○ を含む見出しなら split("○")
  subsections: Container[];       // 鍵は "s2.u0"…
  repeat: RepeatGroup | null;
}
export interface TemplateShape { title: string; root: Container; sections: Section[] }

export interface RepeatEntry { name: string; values: Record<string, string> }
export type FieldValue = string | string[] | string[][] | RepeatEntry[];
export type FormValues = Record<string, FieldValue>;
export type OpenResult = { ok: true; values: FormValues } | { ok: false; reason: string };

/** 見出し・名前の最後の（…）を取る。「困りごと（一文で）」→「困りごと」 */
export function headingKey(text: string): string;
/** ○ の入力欄の読み上げの名前「直前の語（直後の語）」 */
export function blankAriaLabel(pieces: string[], index: number): string;
export function parseTemplate(template: string): TemplateShape; // 読めなければ TemplateShapeError
```

- [ ] **Step 2: テストを書く**（`tests/unit/phases/structured-template.test.ts`）。ひな形は `loadAllPhases()`（`@/lib/content/phase`）で本物を読む。設計書 §4.4 の表を、そのまま期待値にする。テスト名と確かめること:
  - `企画: 5 つの節と、作るアプリの文＋項目 3 つ` — `shape.title === "企画"`、`root.parts` が `[]`（はじめの入れ物には欄を作らない）、`sections[2].parts` が `[]`（小節を持つ節の直下）、`sections.map(s => s.heading)` が `["困りごと（一文で）","作るアプリ","作る範囲","使う場所","職場の許可と名前の守り方"]`、`sections[1].parts` が `[{kind:"text",key:"s1.p0",hint:"どんなアプリで、困りごとを楽にするか"},{kind:"item",key:"s1.p1",label:"入力するもの"},{…"一覧にするもの"},{…"保存するもの"}]`、`sections[2].subsections` の見出しが `["最初に作るもの","今回は作らないもの"]` で各 `parts` が `[{kind:"list",key:"s2.u0.p0",ordered:false,label:null,example:null}]`。
  - `要件定義: 使う人ごとにできることは増やせるまとまり、画面の見出しに ○ が 1 つ` — `sections[1].parts` が `[]`、`sections[1].repeat` が `{key:"s1.r",placeholder:"（使う人{n}）",nameLabel:"使う人",minEntries:2,parts:[{kind:"list",key:"p0",…}]}`、`sections[3].headingPieces` が `["画面（全部で "," 画面）"]`、`sections[3].parts[0]` が `ordered: true`。
  - `設計: 画面の下書きとデータは増やせるまとまり、画面の移り方は例の形つきの一覧、構成は固定の小節 2 つ` — `sections[0].repeat.placeholder === "（画面{n}の名前）"`、`nameLabel === "画面の名前"`、`sections[1].parts[0].example === "（画面）→（ボタンやリンク）→（画面）"`、`sections[2].repeat` は `placeholder: "（しまうものの名前）"`・`minEntries: 1`・parts が項目「項目」「例」、`sections[3].subsections[0].parts[0].hint === "画面はどこで動き、データをどこにしまうか"`。
  - `タスク分解: 節は無く、はじめに書き込む所・決まった文・表` — `sections` が `[]`、`root.parts` の kind が `["blanks","fixed","table"]`、`blanks.pieces` が `["残り日数: "," 日（試作 "," 日 + 本番化 "," 日）"]`、表の `header` が `["日","やること","できたと分かること"]`・`separator === "|---|---|---|"`・`seed` が `[["1日目","試作:",""],["2日目","試作:",""],["3日目","試作:",""],["4日目","本番化:",""]]`。
  - `振り返り: ラベル付きの一覧 2 つ、項目 3 つ、一覧、説明の無い文` — `sections[0].parts` が `[{kind:"list",key:"s0.p0",label:"作ったもの",…},{kind:"list",key:"s0.p1",label:"作らなかったもの（と、その理由）",…}]`、`sections[3].parts` が `[{kind:"text",key:"s3.p0",hint:null}]`。
  - `blankAriaLabel は「直前の語（直後の語）」` — タスク分解の pieces で `0→"残り日数（日）"`・`1→"試作（日）"`・`2→"本番化（日）"`、要件定義の見出しで `0→"全部で（画面）"`。
  - `headingKey は最後の（…）だけ取る` — `"困りごと（一文で）"→"困りごと"`、`"試作（codeship の中）"→"試作"`、`"作ったもの／作らなかったもの"` はそのまま。
  - `読めないひな形は TemplateShapeError` — `"# a\n\n#### b\n"`（#### 以下）、`"# a\n\n## b\n### c\n### （d1）\n"`（固定と増やせるを混ぜる）、`"# a\n\n## b\nラベル:\n\n## c\n"` と `"# ひな形\n困りごと:"`（`:` で終わる行のすぐ下に一覧が無い。設計書 §4.1。後者は今の `phase-editor.test.tsx` のひな形で、これが読めない形であることに今のテストが頼る）、`"# a\n\n## b\n（x）\n\n（y）\n- z\n（w）\n"`（文が 2 つ）。
- [ ] **Step 3:** 落ちることを確かめる → `parseTemplate` を §4.1・§4.2 の順の決まりで書く（行の判定の順: 空行 → `（…）` → `- 名前:` → 記号だけ → `- 例の文` → `名前:`（次の一覧と組にする）→ `○` → `|` → 決まった文）。
- [ ] **Step 4:** `npx vitest run tests/unit/phases/structured-template.test.ts` → 通る。`npx tsc --noEmit`。

---

## Task 3: 組み立てる（`emptyValues`・`fieldsToBody`）

**Files:** Modify `src/lib/phases/structured.ts`; Create `tests/unit/phases/structured-assemble.test.ts`

設計書 §5 を読む。

- [ ] **Step 1: 形**

```ts
/** どの欄も空の値（増やせるまとまりは minEntries 個の空、表はひな形の行、書き込む所は空文字） */
export function emptyValues(shape: TemplateShape): FormValues;
/** §5 の決まりで Markdown にする。最後は改行 1 つ */
export function fieldsToBody(shape: TemplateShape, values: FormValues): string;
```

- [ ] **Step 2: テストを書く**（テスト名と確かめること）
  - `企画: 空の値は設計書 §5 の例と 1 字も同じ` — 設計書のコードブロックの文字列（最後に `\n`）と `toBe`。
  - `タスク分解: 空の値を組み立てるとひな形の文字列そのもの` — `fieldsToBody(shape, emptyValues(shape)) === phase.template`。
  - `要件定義・設計・振り返り: 空の値の組み立て` — それぞれ期待する文字列と `toBe`（要件定義は `## 使う人`／`## 使う人ごとにできること`／`## 機能`＋`### 必須`＋`### できれば`／`## 画面（全部で ○ 画面）` だけ。振り返りは `作ったもの:` と空行と `作らなかったもの（と、その理由）:`、項目 3 行）。
  - `文は見出しのすぐ下、項目はまとめて、かたまりの間は空行 1 つ` — 企画の `s1.p0 = "スマホで希望を出すアプリ"`、`s1.p1 = "希望の日"` → `"## 作るアプリ\nスマホで希望を出すアプリ\n\n- 入力するもの: 希望の日\n- 一覧にするもの:\n- 保存するもの:\n"` を含む。
  - `項目の 2 行目からは空白 2 つを付け、中の空行は落とす` — `"A\n\nB"` → `"- 入力するもの: A\n  B"`。
  - `一覧は 1 行に 1 つ、記号を付け、打った記号は 1 つだけ取る` — `"希望の入力\n- 一覧\n\n  入れ子"` → `"- 希望の入力\n- 一覧\n  入れ子"`。
  - `番号付きの一覧は 1. から振り直す` — 要件定義 `s3.p0 = "3. ログイン\n入力"` → `"1. ログイン\n2. 入力"`。
  - `見出しの ○ は値で埋め、空なら ○ のまま` — `s3.h = ["3"]` → `"## 画面（全部で 3 画面）"`、`[""]` → `"## 画面（全部で ○ 画面）"`。
  - `増やせるまとまり: 名前が空ならひな形の形、すべて空なら出さない` — 設計 `s0.r = [{name:"",values:{p0:"見出し"}},{name:"",values:{p0:""}},{name:"一覧画面",values:{p0:""}}]` → `"### （画面1の名前）\n- 見出し"` と `"### 一覧画面"` を含み、`（画面2の名前）` を含まない。
  - `文の行の頭の # は \\# にする` — 文の欄の `"# メモ\n## メモ2\n#タグ"` → 本文に `"\\# メモ\n\\## メモ2\n#タグ"`（`#タグ` は見出しでないので逃がさない）、`/^#{1,6} メモ/m` の行が無い。
  - `一覧・項目の # は逃がさない` — 一覧の値 `"# メモ"` → `"- # メモ"`（`\\` が無い）、項目の値 `"A\n# B"` → `"- 入力するもの: A\n  # B"`。
  - `項目の値の前後の空行を落とす` — `"\nA\n"` → `"- 入力するもの: A"`。
  - `表のセルの | と ｜ は \\| にし、今日やることの表として読める` — タスク分解の表の 1 行目を `["1日目","試作: A|B｜C","分かる"]` にして組み立て、`parseTaskTable(body)` の 1 行目が `{day:1,todo:"試作: A|B|C",done:"分かる"}`（`parseTaskTable` は `@/lib/development-today`）。
  - `書き込む所は値で埋める` — `root.p0 = ["14","8","5"]` → `"残り日数: 14 日（試作 8 日 + 本番化 5 日）"`。
- [ ] **Step 3:** 落ちることを確かめる → 実装 → `npx vitest run tests/unit/phases/structured-assemble.test.ts` → 通る。

---

## Task 4: 学習者の文を取り出す（`learnerText`）

**Files:** Modify `src/lib/phases/structured.ts`; Create `tests/unit/phases/structured-learner-text.test.ts`

設計書 §8 を読む。**`bodyToFields` の処理を使わずに**、行ごとの決まりだけで書く。

- [ ] **Step 1: 形** `export function learnerText(shape: TemplateShape, body: string): string[];`
- [ ] **Step 2: テストを書く**
  - `ひな形そのものからは何も取り出さない（タスク分解は表のはじめの行のセルだけ）` — 企画・要件定義・設計・振り返りは `[]`。タスク分解は `["1日目","試作:","2日目","試作:","3日目","試作:","4日目","本番化:"]`。
  - `記号・項目の名前・ラベルを取り、文だけを順に返す` — 企画の評価例 `shift-good` の `learnerText` の先頭 4 つが `["バイト先のカフェで、…1時間かかっている。","スタッフがスマホで…アプリ。","希望の日付と時間","全員の希望（日付ごと）"]`（文は問題集からそのまま取る）。
  - `作ったもの: X は X を返し、作ったもの: と - X の 2 行でも同じ` — `learnerText(retro, "作ったもの: A")` と `learnerText(retro, "作ったもの:\n- A")` がどちらも `["A"]`。
  - `最後の（…）を取ったラベルも取る` — `"作らなかったもの: B"` → `["B"]`。
  - `○ の見出し・行は中身だけ（○ は取らない）` — `"## 画面（全部で 3 画面）"` → `["3"]`、`"残り日数: 14 日（試作 ○ 日 + 本番化 ○ 日）"` → `["14"]`。
  - `ひな形にない見出しは文として返す` — `"## メモ"` → `["メモ"]`。まとめの名前 `"### 一覧画面"` → `["一覧画面"]`、`"### （画面3の名前）"` → `[]`。
  - `\\# は # に戻して返す` — `"\\# メモ"` → `["# メモ"]`。`"- # メモ"` → `["# メモ"]`（一覧の行は逃がしていないので、そのまま）。
  - `項目名を取ったあとの記号ももう 1 つ取る` — 企画で `"- 入力するもの: - 希望の日"` と `"- 入力するもの:\n  - 希望の日"` がどちらも `["希望の日"]`。
- [ ] **Step 3:** 実装 → `npx vitest run tests/unit/phases/structured-learner-text.test.ts` → 通る。

---

## Task 5: 本文を欄に分ける（`bodyToFields`）と往復の保証

**Files:** Modify `src/lib/phases/structured.ts`; Create `tests/unit/phases/structured-open.test.ts`

設計書 §6・§8・§10（R1〜R10 の文）を読む。理由の文は `structured.ts` の中に定数で置く（`REASON_*`）。

- [ ] **Step 1: 形** `export function bodyToFields(shape: TemplateShape, body: string): OpenResult;`（最後に §6 の 7 で `learnerText` を比べる）
- [ ] **Step 2: テストを書く**。共通の確かめを関数にする:

```ts
function expectRoundTrip(shape: TemplateShape, body: string) {
  const opened = bodyToFields(shape, body);
  if (!opened.ok) throw new Error(opened.reason);
  const rebuilt = fieldsToBody(shape, opened.values);
  expect(learnerText(shape, rebuilt)).toEqual(learnerText(shape, body));
  const again = bodyToFields(shape, rebuilt);
  expect(again.ok).toBe(true);
  if (again.ok) expect(fieldsToBody(shape, again.values)).toBe(rebuilt);
}
```

  テスト名と確かめること（`describe.each` で 5 つのフェーズを回す）:
  - `{phase}: ひな形そのものは分けられ、どの欄も空` — `bodyToFields(shape, template)` が ok で、`fieldsToBody(values) === fieldsToBody(emptyValues(shape))`。`expectRoundTrip`。
  - `{phase}: 空の値の組み立ても往復で変わらない` — `expectRoundTrip(shape, fieldsToBody(shape, emptyValues(shape)))`。
  - `{phase}: すべての欄に文を入れた値も往復で変わらない` — 各欄に「欄の鍵＋改行入りの文」を入れた値（増やせるまとまりは 3 つ、表は 5 行、`#` で始まる行・`- ` で始まる行・`|` を含むセルを混ぜる）を組み立てて `expectRoundTrip`。さらに `bodyToFields(rebuilt).values` から組み立てたものが元の値を組み立てたものと同じ。
  - `{phase}: 評価の問題集の例はどれも、分けられれば往復で変わらず、分けられなければ理由を返す` — `loadPhaseEvals()` の全部の例で、ok なら `expectRoundTrip`、そうでなければ `reason` が空でない。加えて分けられない例の id と理由を `toMatchInlineSnapshot` ではなく明示の一覧で確かめる（設計書の決まりから手で読んだ見込み。下に無い例は ok）:
    - 企画: `shift-all-vague` は R7（題のすぐ下の文。はじめの入れ物には欄が無い）。ほかは ok（`shift-real-name`・`expense-split-real-name` の空行をはさんだ「例: …」は文の欄に入る）。
    - 要件定義: `shift-no-priority` は R7（`機能` の直下の一覧）、`shift-no-roles` は R7（`使う人ごとにできること` の直下の文）、`shift-all-bad` は R7（題のすぐ下）。`shift-vague-screens`（`## 画面` は（…）を取った名前で当たり、文は番号付きの一覧に入る）・`expense-too-much` は ok。
    - 設計: すべて R1（`## 画面ごとにあるもの`）。
    - タスク分解: `shift-no-production`（`残り日数: 14 日`）と `shift-production-first`（`本番化 4 日 + 試作 6 日` の順）は R7。`shift-good` は ok で `root.p0` が `["14","8","5 日、予備 1"]`。`expense-good`（`残り日数: 未設定（試作 6 日 …`）も R7（実装のあとで確かめた結果: 「未設定」のあとの「日」が無く、§6 の「書き込む所の形に合う行」にならない。文は失わず、まとめて書く形で開く）。
    - 振り返り: `shift-stumble-no-resolution` は R7（項目だけの節のふつうの文）、`shift-thin` は R7（題のすぐ下）。`shift-good` は ok で `s0.p1`（作らなかったもの）に `"締め切り日の通知。…"` が入る。`expense-no-ai`（AI の使い方が空）は ok。
    （実装のあとで全部の例の結果を一覧にして、この一覧を最新にする。見込みとちがう例は、理由がこの設計どおりかを 1 つずつ見て、決まりの穴なら設計書を直す。）
  - `{phase}: previous（前のフェーズの本文）も、前のフェーズの形で同じ確かめ` — `previous` がある例は、`previous` を前のフェーズ（`PHASE_IDS` の 1 つ前）の形で `bodyToFields` し、ok なら `expectRoundTrip`。
  - `{phase}: 崩した本文でも文を失わない（決まった種の乱数で 200 通り）` — ひな形と評価の例から、行を 消す・2 行を入れかえる・空白 2 つで字下げする・頭に `- ` を足す・`##` の見出しの名前を変える・空行を足す、を 1〜4 回した本文を作る（乱数は種を固定した小さな関数をテストの中に書く。`Math.random` は使わない）。どれも `bodyToFields` が ok でないか、ok なら `expectRoundTrip` が通る。落ちたら、その本文を下の「崩れた本文」の例に足してから直す。
  - 崩れた本文（企画）:
    - `ひな形にない ## は R1` — `"# 企画\n\n## メモ\nあ\n"` → `{ok:false, reason:"「## メモ」は、ひな形にない見出しです"}`。
    - `同じ ## が 2 回は R2`、`## の順番が逆は R3`、`### がひな形に無いは R4`（`## 作る範囲\n### あとで\n`）、`#### は R5`、`# の題が違うは R6`（`# きかく`）、`項目のあとのふつうの文は R7`（`## 作るアプリ\n- 入力するもの: a\nメモ` → 理由に `「作るアプリ」` と `メモ` を含む）、`同じ項目が 2 回は R10`。
    - `（）の行を消さずに下に書いた文は、（）の行だけ落として分ける` — `"## 困りごと（一文で）\n（誰が、どんなことで困っているか）\n店長が困っている\n"` → `s0.p0 === "店長が困っている"`。
    - `見出しの（…）を消した見出しも当たる` — `"## 困りごと\nあ\n"` → ok、`s0.p0 === "あ"`。
    - `# の見出しが無くてもよい` — `"## 使う場所\n自分だけ\n"` → ok。
    - `文の中の空行は残る` — `"## 使う場所\nA\n\nB\n"` → `s3.p0 === "A\n\nB"`。
    - `項目の続きの行（空白で始まる）は項目に入る` — `"- 入力するもの: A\n  B\n"` → `s1.p1 === "A\nB"`。
    - `項目の次の行に字下げした一覧も項目に入り、往復で変わらない` — `"## 作るアプリ\n- 入力するもの:\n  - 希望の日\n"` → ok、`expectRoundTrip`。
    - `項目の次の行に字下げせずに書いた値は R7` — `"## 作るアプリ\n- 入力するもの:\n希望の日\n"` → ok でない。
    - `題のすぐ下の文は R7（いちばん上の見出しのすぐ下）` — `"# 企画\n\nアプリを作る\n"` → 理由が `いちばん上の見出しのすぐ下に、どの欄にも入らない文があります（「アプリを作る」）`。
    - `インデントした ## は見出しにしない` — `"## 使う場所\n  ## メモ\n"` → ok、`s3.p0` に `"  ## メモ"`。
    - `\r\n の本文も読める`。
  - 崩れた本文（要件定義・設計・振り返り）:
    - `要件定義: ### の名前がまとめの名前、（使う人3）は名前が空、すべて空のまとまりは落としてひな形の数まで足す`。
    - `設計: データの項目と例がまとめごとに入る` — `"## データ\n### 希望\n- 項目: 日付, 時間\n- 例: 1/10\n"` → `s2.r[0] = {name:"希望",values:{p0:"日付, 時間",p1:"1/10"}}`。
    - `振り返り: 作ったもの: の後ろの文は一覧の 1 行目になる`。
  - `どの崩れた本文でも、ok でないときは本文を変えずに理由だけ返す`（`bodyToFields` は本文を返さない・副作用が無いことを型で確かめる程度でよい）。
- [ ] **Step 3:** 落ちることを確かめる → 実装（§6 の 1〜7 の順）→ `npx vitest run tests/unit/phases` → 通る。
- [ ] **Step 4:** `npx tsc --noEmit`、`timeout 60 npx eslint src/lib/phases/structured.ts tests/unit/phases/*.ts`。

---

## Task 6: 値を変える関数

**Files:** Create `src/lib/phases/structured-values.ts`, `tests/unit/phases/structured-values.test.ts`

- [ ] **Step 1: 形**（どれも新しいオブジェクトを返し、引数を書きかえない）

```ts
export function setValue(values: FormValues, key: string, value: string | string[]): FormValues;
export function setRepeatEntry(values: FormValues, key: string, index: number, entry: RepeatEntry): FormValues;
export function addRepeatEntry(values: FormValues, key: string, parts: Part[]): FormValues; // 空のまとまりを末尾に
export function removeRepeatEntry(values: FormValues, key: string, index: number): FormValues;
export function isEntryEmpty(entry: RepeatEntry): boolean; // 名前も値もすべて空白だけ
export function nextDayLabel(rows: string[][]): string;      // 最後の行の日が「N日目」なら「N+1日目」、ちがえば ""
export function addTableRow(values: FormValues, key: string, columns: number): FormValues; // [nextDayLabel, "", …]
export function removeTableRow(values: FormValues, key: string, index: number): FormValues;
export function setTableCell(values: FormValues, key: string, row: number, col: number, value: string): FormValues;
```

- [ ] **Step 2: テスト**（名前と確かめること）: `setValue は元の値を変えない`／`addRepeatEntry は parts の鍵ごとに空文字のまとまりを足す`／`removeRepeatEntry は指定の 1 つだけ消す`／`isEntryEmpty は空白だけなら true`／`nextDayLabel: 4日目 → 5日目、空の表 → 1日目、「準備」→ ""`／`addTableRow は日を数えて足す`／`removeTableRow`／`setTableCell`。
- [ ] **Step 3:** 実装 → `npx vitest run tests/unit/phases/structured-values.test.ts` → 通る。

---

## Task 7: content:check でひな形の形を確かめる

**Files:** Modify `src/lib/content/phase.ts`, `tests/unit/content/phase.test.ts`

- [ ] **Step 1: テストを書く** — `checkPhases: ひな形が項目ごとの形で読めなければエラー`（企画のひな形を `"# 企画\n\n#### x\n"` にした phases で、`フェーズ「plan」のひな形を項目ごとの欄に分けられません（…）` を含む）／`checkPhases: 今のひな形ではエラーが無い`（`loadAllPhases()` で `[]`）。
- [ ] **Step 2:** `checkPhases` の各フェーズで、`parseTemplate` が投げたら上の文を足す。読めたら、`bodyToFields(shape, template)` と `bodyToFields(shape, fieldsToBody(shape, emptyValues(shape)))` が ok であることも確かめ、ok でなければ `フェーズ「{id}」のひな形が、項目ごとの欄から組み立て直せません（{理由}）`。
- [ ] **Step 3:** `npx vitest run tests/unit/content/phase.test.ts`、`npm run -s content:check` → 通る。

---

## Task 8: 書く欄の状態に「書き方」を足す（reducer）

**Files:** Modify `src/app/development/[phase]/phase-editor.tsx`, `tests/unit/phase-editor.test.tsx`

設計書 §7・D2・D6〜D8 を読む。今のテストを壊さないこと（`initialEditorState(initial, saved)` と `{ type: "restore", draft }` は今のまま使えるようにする）。

- [ ] **Step 1: 形**

```ts
export type EditorView = { mode: "form"; values: FormValues } | { mode: "free"; notice: string | null };
// EditorState に足す: view: EditorView
export type EditorAction =
  // shape を渡したときは、本文を下書きに置きかえたときだけ view も openEditorView(shape, draft, "open") に置きかえる。
  // 置きかえないと、保存版から作った欄の値が残り、欄を触った途端に組み立て直しで下書きの文が消える（設計書 §7）
  | { type: "restore"; draft: string | null; shape?: TemplateShape | null }
  | { type: "formChange"; values: FormValues; body: string }
  | { type: "useFree" }
  | { type: "useForm"; opened: OpenResult }
  | /* 今の action はそのまま */;
export function initialEditorState(initial: string, saved: string | null, view?: EditorView): EditorState; // 省略時 { mode: "free", notice: null }
/** ひな形を読む。読めなければ null（まとめて書く形だけになる） */
export function safeParseTemplate(template: string): TemplateShape | null;
/** 開いたとき（"open"）・切りかえたとき（"toggle"）の書き方。分けられなければ free と N1 / N2 の文 */
export function openEditorView(shape: TemplateShape | null, body: string, when: "open" | "toggle"): EditorView;
/** 欄の値から本文。保存版（無ければひな形）の値と同じ組み立てなら、保存版の文字列そのもの（D6） */
export function formBody(shape: TemplateShape, values: FormValues, baseline: string): string;
```

  reducer: `formChange` は `body` と `view.values` を変え、`message` を消す（`change` と同じ）。`useFree` は `{mode:"free",notice:null}`（本文は変えない）。`useForm` は `opened.ok` なら `{mode:"form",values}`、ちがえば `{mode:"free",notice:N2(reason)}`（本文は変えない）。`editorViewState` は `view` も返す。

- [ ] **Step 2: テストを書く**（`describe("書き方の切りかえ")`）
  - `openEditorView: ひな形そのものは項目ごとで開く`（企画の本物のひな形）。
  - `openEditorView: 分けられない本文はまとめてで開き、N1 の文に理由を入れる` — `"# 企画\n\n## メモ\n"` → `notice` が `"この文章は、ひな形と形がちがうところがあるので「まとめて書く」形で開きました（「## メモ」は、ひな形にない見出しです）。書いた文はそのままです"`。
  - `openEditorView: ひな形が読めなければ notice の無いまとめて`（shape null）。
  - `useFree は本文を変えない`／`useForm: 分けられないときは切りかえず N2 を出し、本文を変えない`／`useForm: 分けられても本文は変えない`。
  - `formChange は本文と値を変え、メッセージを消す`。
  - `formBody: ひな形から何も書いていなければひな形の文字列そのもの` — `formBody(shape, emptyValues(shape), template) === template`、よって `editorViewState(...).dirty === false`。
  - `formBody: 書いて元に戻したら保存版の文字列そのもの` — 保存版（往復で形が変わる書き方、例: `作ったもの: A`）を分けた値で `formBody` → 保存版と `toBe`。
  - `formBody: 1 字でも変えたら組み立てた本文`。
  - `restore: 下書きに置きかえたら、書き方と欄の値も下書きから作り直す` — 企画の保存版（`s0.p0` が「保存版の困りごと」）を項目ごとで開いた状態に、`s0.p0` が「下書きの困りごと」の下書きで `restore`（`shape` つき）→ `view.mode === "form"` で `view.values["s0.p0"] === "下書きの困りごと"`。続けて別の欄を `formChange` で変えた本文に「下書きの困りごと」が残る。
  - `restore: 分けられない下書きなら、まとめて書く形と N1` — 下書き `"# 企画\n\n## メモ\nあ\n"` → `view.mode === "free"`、`notice` に `「## メモ」は、ひな形にない見出しです`、本文は下書き。
  - `restore: 下書きが無い・保存版と同じなら state をそのまま返す`（今のテストの `toBe(fresh)` と同じ）。`shape` を渡さない restore は今のまま本文だけ変える（今のテストが通る）。
- [ ] **Step 3:** 実装 → `npx vitest run tests/unit/phase-editor.test.tsx` → 今のテストも含めて通る。

---

## Task 9: 項目ごとの欄（見た目）

**Files:** Create `src/app/development/[phase]/structured-form.tsx`, `tests/unit/structured-form.test.tsx`

設計書 §9・§10 を読む。`"use client"`。状態は持たず、値と変更の関数を受け取る（focus の移動のための `useRef`/`useEffect` だけ持つ）。

- [ ] **Step 1: 形**

```ts
export interface StructuredFormProps {
  shape: TemplateShape;
  values: FormValues;
  onChange: (values: FormValues) => void;
  /** まとめを消す前の確かめ（テストで差しかえる）。既定は window.confirm */
  confirmRemove?: (message: string) => boolean;
}
export function StructuredForm(props: StructuredFormProps): React.JSX.Element;
```

  入れ物の出し方: 欄が 1 つなら `<div>` に `<label htmlFor>`（見出し）＋説明＋欄、2 つ以上（・小節・まとまりがある）なら `<fieldset><legend>`。id は `useId()` と部品の鍵（`.` を `-` に）から。欄のクラスは今の `field block w-full min-w-0`、ラベルは `field-label`、説明は `meta`。

- [ ] **Step 2: テストを書く**（`renderToStaticMarkup`。企画・要件定義・設計・タスク分解・振り返りの本物のひな形で `emptyValues`）
  - `企画: 見出しごとに本物の label があり、for が textarea の id と同じ` — `困りごと（一文で）`・`入力するもの`・`最初に作るもの` の `<label for="X">` に対し `id="X"` の textarea がある。
  - `（）の文は説明と placeholder に出し、aria-describedby で結ぶ` — `誰が、どんなことで困っているか` が `placeholder` と、`aria-describedby` が指す id の要素の中身の両方にある。本文の値（textarea の中身）には入っていない。
  - `欄が 2 つ以上の節は fieldset と legend` — `作るアプリ` が `<legend` の中。
  - `一覧の欄の説明` — `1行に1つ書きます。行の頭の「-」は要りません` がある。番号付き（要件定義）は `番号は自動でつきます`。設計の画面の移り方は `例の形: （画面）→（ボタンやリンク）→（画面）`。
  - `設計: まとまりごとに名前の欄と「消す」、節に「＋ もう1つ足す」` — `画面の名前` のラベルが 2 つ、`aria-label="画面の下書きに、もう1つ足す"` のボタン、`type="button"`。
  - `タスク分解: 書き込む所は aria-label、表は行ごとに 3 つのラベル付きの入力欄` — `aria-label="残り日数（日）"`、`日`・`やること`・`できたと分かること` のラベルがそれぞれ 4 つ、`＋ 行を足す`、`この行を消す` が 4 つ、「やること」の入力欄の `aria-describedby` の先に `やることの頭に「試作:」か「本番化:」を書きます。`。
  - `要件定義: 見出しの書き込む所の aria-label は「全部で（画面）」`。
  - `振り返り: ラベル付きの一覧のラベルは「作ったもの」と「作らなかったもの（と、その理由）」`。
  - `作るアプリの最初の欄は（）の文がラベルで、同じ文を説明・placeholder に重ねない` — `どんなアプリで、困りごとを楽にするか` が `<label` の中に 1 回だけ出る。
  - `ラベルは欄の上（横に並べない）` — 欄の親に `flex-row`・`grid-cols-` を付けない（375px で押しつぶさない）。
  - `表の行を消すときの確かめ` — `confirmRemove` を差しかえ、文のある行で呼ばれ、「試作:」だけの行では呼ばれない（消す処理は Task 6 の関数を直接呼ぶ小さな関数にして、それをテストする）。
  - `値は欄の中に出る` — `setValue(emptyValues, "s0.p0", "店長が困っている")` で textarea の中身に出る。
- [ ] **Step 3:** 実装 → `npx vitest run tests/unit/structured-form.test.tsx` → 通る。`timeout 60 npx eslint src/app/development/[phase]/structured-form.tsx tests/unit/structured-form.test.tsx`。

---

## Task 10: 書く欄につなぐ（切りかえ・下書き・保存）

**Files:** Modify `src/app/development/[phase]/phase-editor.tsx`, `tests/unit/phase-editor.test.tsx`

- [ ] **Step 1: `PhaseEditorView` に足す props**

```ts
view: EditorView;
shape: TemplateShape | null;
onFormChange: (values: FormValues) => void;
onUseForm: () => void;
onUseFree: () => void;
```

  出し方（§9.1）: 閉じている（`locked`）ときは今の読み取り専用の textarea だけ（切りかえを出さない）。`shape` が null のときも今の textarea だけ。それ以外は、`role="group" aria-label="書き方"` の 2 つのボタン（どちらも `btn btn-sm btn-secondary`、選んでいる方は `aria-pressed="true"` と `border-accent font-bold`。`btn-primary` は「保存」だけ）、字数と変更の印の行、`view.notice` があれば `role="status"` のお知らせ、`view.mode` が `form` なら説明の文と `StructuredForm`、`free` なら今の textarea（ラベル「本文」・記号の説明）。

- [ ] **Step 2: `PhaseEditor` のつなぎ**
  - `const shape = useMemo(() => safeParseTemplate(template), [template])`。
  - `useReducer` の初期化: `initialEditorState(savedBody ?? template, savedBody, locked ? FREE : openEditorView(shape, savedBody ?? template, "open"))`。
  - 下書きの復元の effect: `dispatch({ type: "restore", draft: readDraft(key), shape })`、deps は `[key, locked, shape]`（`shape` は `useMemo` で変わらない）。effect の中で `state` を読まない（`react-hooks/exhaustive-deps` に掛かり、保存のあとの `revalidatePath` で props が変わったときに復元をやり直さないように）。書き方は reducer の `restore` が決める（Task 8）。
  - `onFormChange(values)`: `const body = formBody(shape, values, savedRef.current ?? template)` → `bodyRef.current = body` → `dispatch({ type: "formChange", values, body })` → `draft.call(body)`（今の `onChange` と同じ順）。
  - `onUseFree`: `dispatch({ type: "useFree" })`。`onUseForm`: `dispatch({ type: "useForm", opened: bodyToFields(shape, bodyRef.current) })`。
  - `formBody` が毎回 `bodyToFields(baseline)` をしなくてよいよう、「保存版（無ければひな形）を分けて組み立てたもの」は保存版の文字列ごとに覚えておく（`structured.ts` に 1 つだけ覚える小さなキャッシュ、または `formBody` に組み立て済みの値を渡す形）。50,000 字の本文で 1 字打つたびに分け直さないため。
  - 保存・レビューの処理（`editorHandlers`）は変えない（本文は `bodyRef` から読む）。
- [ ] **Step 3: テストを書く**（`renderEditor`・`renderView` の助けを、本物の企画のひな形でも呼べるようにする。今のテストのひな形 `"# ひな形\n困りごと:"` は読めない形なので、今のテストはまとめて書く形のまま通る）
  - `保存版が無ければ、項目ごとに書く形で開き、切りかえのボタンを出す` — 企画のひな形で `aria-pressed="true"` が `項目ごとに書く` のボタンに付く、`まとめて書く（今の形）` のボタンがある、`困りごと（一文で）` のラベルがある、`id="phase-body"` の textarea は無い。
  - `分けられない保存版は、まとめて書く形とお知らせで開く` — `savedBody: "# 企画\n\n## メモ\nあ\n"` → `role="status"` に `まとめて書く」形で開きました`、`id="phase-body"` の textarea の中身に `## メモ`。
  - `閉じているフェーズは今の読み取り専用の textarea だけで、切りかえを出さない`。
  - `ひな形が読めなければ切りかえを出さない`（今のテストのひな形で）。
  - `項目ごとの形でも、字数と「保存していない変更があります」を出す` — `renderView({ view: {mode:"form", values}, shape, body: "…", dirty: true })`。
  - `保存版と違う下書きがあれば、下書きを分けて項目ごとで開く`（今の `保存版と違う下書きがあれば下書きを出して知らせる` と同じ作りで、reducer に `restore` と `openEditorView` の結果を通して確かめる）。
- [ ] **Step 4:** `npx vitest run tests/unit/phase-editor.test.tsx tests/unit/structured-form.test.tsx tests/unit/phases` → 通る。`npx tsc --noEmit`、`timeout 60 npx eslint "src/app/development/[phase]/phase-editor.tsx" tests/unit/phase-editor.test.tsx`。

---

## Task 11: ホームの開発期の入口

**Files:** Create `src/app/enter-development.tsx`, `tests/unit/enter-development.test.tsx`; Modify `src/app/page.tsx`

設計書 D1・§10 を読む。`node_modules/next/dist/docs/app/api-reference/components/link.md` を読む。

- [ ] **Step 1: 形**（サーバーコンポーネントのまま。`"use client"` は付けない）

```tsx
/** 基礎期の課題をすべて出したときの「今日やること」の中身。いちばん目立つ主ボタン */
export function BasicsDone(): React.JSX.Element;
/** 未提出があるうちの、進み具合の欄の副ボタン */
export function EnterDevelopmentButton(): React.JSX.Element;
```

  `BasicsDone`: `<div className="space-y-3"><p>基礎期の課題はすべて提出しました。次は開発期です。自分で作るアプリの企画から書きます</p><p><Link href="/development/start" className="btn btn-primary">開発期へ進む<span aria-hidden="true"> →</span></Link></p></div>`。
  `EnterDevelopmentButton`: `<Link href="/development/start" className="btn btn-secondary">開発期へ進む</Link>`。

- [ ] **Step 2: テストを書く**
  - `全部出したら、主ボタン「開発期へ進む →」で /development/start へ` — `href="/development/start"`、`class` に `btn-primary`、文に `基礎期の課題はすべて提出しました`、markup に `開発期へ進む<span aria-hidden="true"> →</span>`（`→` は span の中なので、`開発期へ進む →` という続いた文字列では探さない）。
  - `未提出があるうちは、副ボタン「開発期へ進む」` — `btn-secondary`、`→` が無い。
- [ ] **Step 3: `page.tsx`** — `EnterDevelopmentLink` を消す。「今日やること」の `next` が無いときの中身を `<BasicsDone />` に。「進み具合」の欄の `{!inDevelopment && (<p className="mt-2"><EnterDevelopmentLink /></p>)}` を `{!inDevelopment && next && (<p className="mt-4"><EnterDevelopmentButton /></p>)}` に（全部出したら下には出さない）。ほかは変えない。
- [ ] **Step 4:** `npx vitest run tests/unit/enter-development.test.tsx`、`npx tsc --noEmit`、`timeout 60 npx eslint src/app/enter-development.tsx src/app/page.tsx tests/unit/enter-development.test.tsx`。
- [ ] **Step 5: コミット**（この Task だけで 1 つ）: `ホーム: 開発期の入口をボタンにする`。

---

## Task 12: ブラウザの確認（ログインがあるときだけ）

**Files:** Modify `tests/browser/development.spec.ts`

今のファイルの未ログインの 2 つはそのまま。`tests/browser/project.spec.ts` と同じく、`E2E_DEV_EMAIL`/`E2E_DEV_PASSWORD` が無ければ飛ばす `test.describe("ログインして使う")` を足す。**保存・レビューは押さない**（学習者の版を増やさない）。

- [ ] **Step 1: テスト** `企画: 項目ごとの欄に書くと、まとめて書く形の本文の見出しの下に入り、読み込み直すと下書きが戻る`
  1. `/login` でログイン（`project.spec.ts` の `beforeEach` と同じ）。`/development/plan` を開く。
  2. `getByRole("button", { name: "項目ごとに書く" })` の `aria-pressed` が `"true"` でなければ `test.skip(true, "保存版が項目ごとに分けられない形なので飛ばします")`。
  3. `getByLabel("困りごと（一文で）")` に `E2E の確認 ${Date.now()}` を fill。字数の行に `保存していない変更があります` が出る。
  4. `まとめて書く（今の形）` を押す → `getByLabel("本文")` の値に `## 困りごと（一文で）\nE2E の確認` を含む。
  5. `項目ごとに書く` を押す → `getByLabel("困りごと（一文で）")` の値が 3 の文。
  6. 下書きは 500ms 待ってから書かれるので、`expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith("codeship:phase-draft:") && k.endsWith(":plan") && localStorage.getItem(k)!.includes("E2E の確認")))).toBe(true)` で書かれたのを待ってから `page.reload()` → `保存していない下書きがあります` が出て、`getByLabel("困りごと（一文で）")` の値が 3 の文。
  7. 後片づけ（`finally` で）: 始める前に企画の下書きの key と値を覚えておき、終わったら元に戻す（無かったなら消す）。ほかのフェーズの下書きには触らない。
- [ ] **Step 2:** 環境変数が無い場所では `npx playwright test tests/browser/development.spec.ts --trace off` が飛ばされて通ることを確かめる。ある場所では `E2E_BASE_URL=http://localhost:3000 E2E_DEV_EMAIL=… E2E_DEV_PASSWORD=… npx playwright test tests/browser/development.spec.ts --trace off`。

---

## Task 13: 全体の確かめとコミット

- [ ] `npx tsc --noEmit`
- [ ] `npx vitest run tests/unit`
- [ ] `npm run -s content:check`
- [ ] `timeout 60 npx eslint src/lib/markdown-table.ts src/lib/development-today.ts src/lib/phases/structured.ts src/lib/phases/structured-values.ts src/lib/content/phase.ts "src/app/development/[phase]/phase-editor.tsx" "src/app/development/[phase]/structured-form.tsx" src/app/enter-development.tsx src/app/page.tsx tests/unit/markdown-table.test.ts tests/unit/phases tests/unit/content/phase.test.ts tests/unit/phase-editor.test.tsx tests/unit/structured-form.test.tsx tests/unit/enter-development.test.tsx tests/browser/development.spec.ts`
- [ ] `git status` で `node_modules` が入っていないこと・直さないファイルに差が無いことを確かめる。
- [ ] 手で（`npm run dev`、Chrome、幅 375px と 1280px）: 設計書 §12 の「手で」の項目。
- [ ] コミット（ファイルを名指しで `git add`）: `開発期: 企画などを項目ごとの欄で書けるようにする`。末尾に Global Constraints の 2 行。push しない。
