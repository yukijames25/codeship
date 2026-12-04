# 計画6c: 3週目（11〜15日目）の教材 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 2週目を終えた学習者が、11〜15日目の解説6ページを順に読み、課題6問（入力 → 一覧 → 合計 → 保存の出費メモまで）を誰にも聞かずに提出できるようにする。Yuki の決定で、リリース（12/5 朝）までに `main` に入れる。

**Architecture:**
- 教材だけを足す。解説は `content/lessons/<id>.md`、課題は `content/assignments/<id>.yaml`、模範解答は `tests/fixtures/solutions/<id>.json`、保存庫は `content/mistakes/<id>.yaml`。どれも2週目（計画6a、`docs/superpowers/plans/2026-12-04-codeship-week2-content.md`）と同じ形。
- 台本（`run_steps`）は計画6b で入った仕組みをそのまま使う（js-09・js-10・mini-03）。実行の仕組み・採点・スキーマには手を入れない。
- Task 1〜5 は1日ずつ「解説 + 課題 + 模範解答」。Task 6〜8 は保存庫を2問ずつ。

**Tech Stack:** Markdown + YAML（zod 4 で検証）、Vitest、Playwright（Chromium は入っている）、tsx。

**Spec:** `docs/superpowers/specs/2026-12-04-week2-3-lessons-design.md`。この計画の範囲は §7 の3（計画6c）。課題の中身は §5.3（js-06-object 〜 mini-03-expense）、解説の中身は §5.4、日と並び順は §5.2、台本は §5.1 と各課題の `run_steps`、保存庫は §5.5。親は `docs/superpowers/specs/2026-12-03-codeship-design.md`。

**作業場所:** worktree `/home/user/codeship-w3`（ブランチ `plan-6c`）。

## Global Constraints

- 運用費0円。DB・SQL の変更なし。新しい npm 依存なし。Yuki が手で実行する作業なし。秘密情報・実在のメールを書かない。
- **実行の仕組みを変えない。** `src/**`・`scripts/**`・`tests/helpers/**`・`tests/browser/*.spec.ts`・`tests/unit/**` は変えない（数を数えるテストが新しい課題で落ちたときだけ、その数を直してよい。報告に書く）。足すのは `content/**`・`tests/fixtures/solutions/*.json`・`tests/fixtures/grading-baseline.json`（`npm run grading:baseline` で作り直す。既存の課題の行は変わらないこと）・`docs/superpowers/notes/2026-12-04-grader-blind-spots.md` だけ。
- 判定の種類は今あるものだけ。基準は spec §5.3 の表を写す（id・deduct・判定・セレクタ・正規表現・`run_steps` はそのまま。`condition`・`label`・`explain` の文はその趣旨で書く）。`deduct` の合計は配点と同じ。考察の基準は `ai`。
- YAML の `regex` は `target`・`pattern`・`violated_when: match | no_match`。表の `\|` は `|`、`\` は YAML の二重引用符の中で2つにする。
- id・`day`・`order`・`points`・`write_in`・`lesson` は spec §5.2 の表どおり。課題の `lesson` は同じ日の order 0 の解説。mini-03 だけ `day15-review`。
- 学習者向けの文: やさしい日本語の です・ます体、短い文、たとえを使う、ふりがななし、用語は初めて出たときに言い換える。用語は1〜2週目と同じ（実行結果＝ページ、出力＝コンソールの欄、HTML / CSS / JS タブ）。
- 解説は1ページ約2,000字（4,000字を超えると `content:check` が警告）。`try-html` / `try-css` / `try-js` / `try` の例を1つ以上、最後に「やってみよう」を1〜3個。**解説の例は本・読書の題材**（出費・シフトは課題だけ）。解説の例が課題の答えにならないこと。
- `<form>` は解説にも課題にも出さない。ボタンは `<button type="button">`。`const`・`forEach`・`for...of`・テンプレート文字列・三項演算子・アロー関数・`innerHTML` は教えないが減点もしない（js-07 の `function` の指定だけ例外。spec §8 の5）。
- 課題文は「**書く場所**」「**使う書き方**（解説の節の見出し）」「**確かめ方**（番号つき。考察で聞くことは、かならずやる手順に入れる）」を必ず書く。出力と表示の形は1文字までコードブロックで示す。金額に `,` を付けない。3つのタブに書く課題（mini-03）は本文の1行目を「この課題は、HTML・CSS・JS の3つのタブに書きます。」にする。
- 模範解答は満点（`ai` 以外に違反なし）。初期コードの行は1文字も変えずに残す（`tests/unit/sim/inject.test.ts` が確かめる）。fixture の書き方は `tests/fixtures/solutions/README.md` と、台本のある既存の課題の fixture にならう。
- 保存庫: 各課題30件以上、型は6種以上、`correct` は2件以上（本当に正しいもの）。ラベルは **Chromium での見え方**（`npm run mistakes:verify`）に従う。spec の予想と合わなければ Chromium に従い、報告に書く。課題の基準を保存庫に合わせて変えない。採点で見えないまちがいは `type: correct`・`hits: []`・id を `blind-` で始め、`explain` で正しい書き方を言う（correct の最低2件に数えない）。
- Playwright は必ず `--trace off`。`playwright install` はしない。
- コミット: 教材は `content: <日> の解説と課題（計画6c）`、保存庫は `content: <課題id> の間違い方を追加（計画6c）`。末尾に次の2行:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_019E2Xz9RNFCveFSuYjN1S3H`
  push しない。

## 確かめのコマンド

| コマンド | 通ったときの出力 |
|---|---|
| `npm run content:check` | 終了コード0。警告が出たら読んで直す |
| `npx vitest run` | すべて PASS |
| `npx playwright test tests/browser/solutions.spec.ts --trace off` | すべて PASS（「1対1」を含む） |
| `npm run mistakes:verify` | すべて PASS |
| `npm run mistakes:stats -- --strict` | 終了コード0 |

## Review Focus

1. **教えていないが正しい書き方**（`const`、`forEach`、`for...of`、分割代入、テンプレート文字列、`innerHTML`、`onclick`、アロー関数（js-07 以外）、`localStorage.clear()`、`<input type="button">`）が減点されない。→ 保存庫の correct。
2. **確かめ方の「試してから元に戻す」の戻し忘れ**（js-06 の `console.log(expenses[0].price)`、js-07 の `wage = 1200`、js-08 の4件目）が output で減点され、`explain` が「元に戻す」を指す。
3. **台本の課題で、画面だけ・保存だけが正しい提出**（`#clear` で画面だけ消す、`expenses` を空にし忘れる、`getItem` の `null` を扱わない）が、Chromium の結果どおりに減点される。
4. **出力欄とページのとりちがえ**（js-08 で `console.log` だけ）が output で落ち、`explain` が「実行結果のページ」を言う。
5. **`JSON.stringify` を忘れた保存**（`[object Object]` が入る）が js-10・mini-03 で減点される。

---

### Task 1: 11日目（day11-object、js-06-object）
**Files:** Create `content/lessons/day11-object.md`、`content/assignments/js-06-object.yaml`、`tests/fixtures/solutions/js-06-object.json`
**Interfaces:** Produces 解説 `day11-object`（day 11、order 0）、課題 `js-06-object`（order 1、10点、`write_in: js`）。基準 id は spec §5.3 の表（`output`・`uses-push`・`uses-dot`・`no-hardcode`・`reflection`）。
- [ ] **Step 1:** fixture を先に置く（初期コードを残し、`push` でおやつ、`for` で5行）。
- [ ] **Step 2:** `npx playwright test tests/browser/solutions.spec.ts --trace off -g "1対1"` → FAIL。
- [ ] **Step 3:** 解説を spec §5.4 の day11-object の行のとおりに書く（例は本: `{ title: "…", pages: … }`）。
- [ ] **Step 4:** 課題を spec §5.3 の js-06-object のとおりに書く。
- [ ] **Step 5:** 確かめのコマンドをすべて通す。`npm run grading:baseline` を回す。
- [ ] **Step 6:** コミット `content: 11日目の解説と課題（計画6c）`。

### Task 2: 12日目（day12-function、js-07-function）
**Files:** Create `content/lessons/day12-function.md`、`content/assignments/js-07-function.yaml`、`tests/fixtures/solutions/js-07-function.json`
**Interfaces:** 解説 `day12-function`（day 12、order 0）、課題 `js-07-function`（order 1、10点、`write_in: js`）。基準 id: `output`・`defines-pay`・`uses-return`・`no-hardcode`・`reflection`。
- [ ] Step 1〜6: Task 1 と同じ流れ（spec §5.3 js-07-function・§5.4 day12-function。解説の例は本の「読み終わる日数」など）。コミット `content: 12日目の解説と課題（計画6c）`。

### Task 3: 13日目（day13-dom、js-08-dom）
**Files:** Create `content/lessons/day13-dom.md`、`content/assignments/js-08-dom.yaml`、`tests/fixtures/solutions/js-08-dom.json`
**Interfaces:** 解説 `day13-dom`（day 13、order 0）、課題 `js-08-dom`（order 1、10点、`write_in: js`）。基準 id は spec §5.3 の js-08-dom の表。
- [ ] Step 1〜6: Task 1 と同じ流れ。fixture の `run.bodyText`・`run.dom` は spec と README のとおりに手で確かめる。コミット `content: 13日目の解説と課題（計画6c）`。

### Task 4: 14日目（day14-event、js-09-event）
**Files:** Create `content/lessons/day14-event.md`、`content/assignments/js-09-event.yaml`、`tests/fixtures/solutions/js-09-event.json`
**Interfaces:** 解説 `day14-event`（day 14、order 0）、課題 `js-09-event`（order 1、10点、`write_in: js`、`run_steps` は spec のとおり）。基準 id は spec §5.3 の js-09-event の表。
- [ ] Step 1〜6: Task 1 と同じ流れ。台本の書き方は計画6b の仕組み（`src/lib/content/schema.ts` の `run_steps`）と、台本を使う既存の課題があればそれにならう。コミット `content: 14日目の解説と課題（計画6c）`。

### Task 5: 15日目（day15-storage、js-10-storage、day15-review、mini-03-expense）
**Files:** Create `content/lessons/day15-storage.md`、`content/lessons/day15-review.md`、`content/assignments/js-10-storage.yaml`、`content/assignments/mini-03-expense.yaml`、`tests/fixtures/solutions/js-10-storage.json`、`tests/fixtures/solutions/mini-03-expense.json`
**Interfaces:** 解説 `day15-storage`（order 0）・`day15-review`（order 2）。課題 `js-10-storage`（order 1、10点、`write_in: js`、`lesson: day15-storage`）、`mini-03-expense`（order 3、20点、`write_in: html`、`lesson: day15-review`、3つのタブ）。基準 id は spec §5.3 の2つの表。
- [ ] Step 1〜6: Task 1 と同じ流れ。day15-review は spec §5.4 のとおり基礎期全体のふりかえりと開発期への案内。16・17日目「Webアプリのしくみ」（別の計画で入る）へ続くことを書く（最終レビューで「開発期へ」の節にまとめた: 16・17日目は基礎期の終わりの解説と課題で、開発期はそのあと）。コミット `content: 15日目の解説と課題（計画6c）`。

### Tasks 6〜8: 保存庫（2問ずつ）
- **Task 6:** `js-06-object`、`js-07-function`（js-07 の「pay を作ったが使わない」は `blind-` で入れ、`docs/superpowers/notes/2026-12-04-grader-blind-spots.md` に足す）
- **Task 7:** `js-08-dom`、`js-09-event`
- **Task 8:** `js-10-storage`、`mini-03-expense`。最後に全体の確かめ（Step 6）。

**Files:** `content/mistakes/<課題id>.yaml`（Task 6 は notes も）、`tests/fixtures/grading-baseline.json`。
**入れるもの:** spec §5.3 の各課題の「間違いの種」をすべてと、§5.5 の correct の一覧のうちその課題で書けるもの。ほかに初心者らしいまちがいを足す。

- [ ] **Step 1:** 課題の YAML、その日の解説、fixture を読む。
- [ ] **Step 2:** 課題ごとに34件以上書く。型は6種以上、本当に正しい correct は2〜3件。1件ごとに別のまちがい。`explain` は1〜3文、答えのコードは1行まで。
- [ ] **Step 3:** `npm run mistakes:verify` を回し、落ちたものは Chromium の結果でラベルかコードを直す（課題は変えない）。
- [ ] **Step 4:** `npm run content:check`・`npm run mistakes:stats -- --strict` → 終了コード0。`npm run grading:baseline`。
- [ ] **Step 5:** コミット `content: <課題id>, <課題id> の間違い方を追加（計画6c）`。報告に、捨てたもの、spec の予想と Chromium が食いちがったもの、意外な採点の動き。
- [ ] **Step 6（Task 8 だけ）: 全体の確かめ。** `npm run lint`、`npm run typecheck`、`npx vitest run`、`npm run content:check`、`npm run mistakes:stats -- --strict`、`npx playwright test --trace off`、ビルド（node_modules がリンクなので、ビルドは scratch のコピーで）。`git diff --stat origin/main...HEAD` に `src/`・`scripts/`・`tests/helpers/`・`tests/browser/` の変更が無い。

### 最終レビューの直し（final-review.md・banks-review.md）
コントローラーの裁定で、次のとおり spec の写しを変えた（spec の該当の行にも書いた）。
- mini-03 の `run_steps`: `click: "#clear"` の直後に `reload: true` を足す（確かめ方 3. と同じにする）。保存庫は Chromium の結果でラベルを付け直す（捕まるようになった `blind-` はふつうの型に、見えなくなったものは `blind-` に）。notes C9。
- js-06 `uses-push`: 正規表現を `\.push\(` に広げる。保存庫の `misconception-push-variable` は `correct-push-variable` に。
- js-10・day15-storage: この画面の保存は `setItem`・`getItem`・`removeItem` で書くこと（`localStorage.名前 = …`・`localStorage["名前"]`・`sessionStorage` は残らない）を、解説と restores-first の explain に書く。
- js-08 `correct-document-write` は `blind-document-write` に。js-08 の `blind-` 5件と js-06 の `blind-hardcoded-parts-sum` を notes C10 に書く。
- 解説の「動かしてみる」で HTML が要る例は、1つの ```` ```try ```` に `--- html` と `--- js` で入れる（13・14日目）。
