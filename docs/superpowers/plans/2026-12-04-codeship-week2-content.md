# 計画6a: 2週目（7〜10日目）の教材 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 1週目を終えた学習者が、7〜10日目の解説5ページを順に読み、課題6問を誰にも聞かずに提出できるようにする。12/17 までに `main` に入れる。

**Architecture:**
- 教材だけを足す。解説は `content/lessons/<id>.md`、課題は `content/assignments/<id>.yaml`、模範解答は `tests/fixtures/solutions/<id>.json`、保存庫は `content/mistakes/<id>.yaml`。どれも1週目（計画2a・2b）と同じ形。
- 実行の仕組み・採点・スキーマには手を入れない（`run_steps` も `localStorage` の代わりも計画6b）。基準は今ある判定の種類だけで書く。
- Task 1〜4 は1日ずつ「解説 + 課題 + 模範解答」。Task 5〜7 は保存庫を2問ずつ。

**Tech Stack:** Markdown + YAML（`yaml`、zod 4 で検証）、Vitest、Playwright（Chromium は入っている）、tsx。

**Spec:** `docs/superpowers/specs/2026-12-04-week2-3-lessons-design.md`。この計画の範囲は §7 の1（計画6a）だけ。課題の中身は §5.3、解説の中身は §5.4、日と並び順は §5.2。親は `docs/superpowers/specs/2026-12-03-codeship-design.md`、形の元は `docs/superpowers/specs/2026-12-04-week1-lessons-design.md`。

**作業場所:** worktree `/home/user/codeship-w23`（ブランチ `plan-6`）。`/home/user/codeship` は触らない。

## Global Constraints

- 運用費0円。DB・SQL の変更なし。新しい npm 依存なし。Yuki が手で実行する作業なし。秘密情報を書かない。
- **実行の仕組みを変えない。** `src/**`・`scripts/**`・`tests/helpers/**`・`tests/browser/*.spec.ts`・`tests/unit/**` は変えない。足すのは `content/**`・`tests/fixtures/solutions/*.json`・`docs/superpowers/notes/2026-12-04-grader-blind-spots.md` だけ。`run_steps` は書かない。
- 判定の種類は `html_has`・`css_has`・`js_uses`・`js_not_uses`・`console_equals`・`text_includes`・`regex`・`ai` だけ。基準は spec §5.3 の表を写す（id・deduct・判定・セレクタ・正規表現はそのまま。`condition` と `explain` の文はその趣旨で書く）。`deduct` の合計は配点と同じ。考察の基準は `ai`。
- YAML の `regex` は `target`・`pattern`・`violated_when: match | no_match`。表の `\|` は `|`、`\` は YAML の二重引用符の中で2つにする（例: `"\\b(for|while)\\s*\\(|\\.forEach\\s*\\("`）。
- id・`day`・`order`・`points`・`write_in`・`lesson` は spec §5.2 の表どおり。課題の `lesson` は同じ日の order 0 の解説。ミニ制作2だけ `day10-review`。
- 学習者向けの文: やさしい日本語の です・ます体、短い文、たとえを使う、ふりがななし、用語は初めて出たときに言い換える。用語は1週目と同じ（実行結果＝ページ、出力＝コンソールの欄、HTML / CSS / JS タブ）。
- 解説は1ページ約2,000字（`content:check` は本文4,000字を超えると警告）。`try-html` / `try-css` / `try-js` / `try` の例を1つ以上、最後に「やってみよう」を1〜3個。
- **解説の例は本・読書の題材**（読んだ本の一覧、ページ数、読んだ日）。出費・シフトは課題だけで使う。解説の例が課題の答えにならないこと（r1 F3）。
- **`<form>` は解説にも課題にも出さない。** ボタンは `<button type="button">`。教えるのは `let`、番号で回す `for`。`const`・`forEach`・`for...of`・テンプレート文字列・三項演算子は教えないが、減点もしない。
- 課題文は「**書く場所**」「**使う書き方**（解説のどの節か。節の見出しを書く）」「**確かめ方**（番号つき。考察で聞くことは、かならずやる手順に入れる。r1 F4）」を必ず書く。出力と表示の形は1文字までコードブロックで示す。金額に `,` を付けない。
- 3つのタブに書く課題（mini-02-shift）は、本文の1行目を「この課題は、HTML・CSS・JS の3つのタブに書きます。」にする（r1 F5）。
- 模範解答は満点（`ai` 以外に違反なし）。初期コードの行（`// ここに書きます` などのコメントや、初期の配列）は1文字も変えずに残す（`tests/unit/sim/inject.test.ts` が全課題の模範解答で確かめる）。`run.bodyText` は空白をまとめた形で書く（表のマスの区切りのタブも空白1つ）。`run.dom` は `html_has` / `css_has` がある課題だけ書き、値は手で1つずつ確かめる（`tests/fixtures/solutions/README.md`）。
- 保存庫: 各課題30件以上、型は6種以上、`correct` は2件以上（本当に正しいもの）。ラベルは **Chromium での見え方**（`mistakes:verify` の結果）に従う。spec の「間違いの種」に書いた予想と合わなければ、Chromium に従い、報告に書く。課題の基準を保存庫に合わせて変えない。
- 採点では当たらないまちがい（spec §5.5 の「採点では見えないまちがい」と、課題文の例を写しただけのもの）は、ローダーの決まり（`correct` 以外は `hits` が要る）に従い、計画3 と同じく `type: correct`・`hits: []` で入れ、id を `blind-` で始め、`explain` で正しい書き方を言う。これは `correct` の最低2件に数えない。
- Playwright は必ず `--trace off`。`playwright install` はしない。
- コミット: 教材は `content: <日> の解説と課題`、保存庫は `content: <課題id> の間違い方を追加`。push しない。

## 確かめのコマンド

各 Task の終わりに、次をすべて通します（Task 1〜4 では `mistakes:*` は今ある保存庫が通ることの確かめ）。

| コマンド | 通ったときの出力 |
|---|---|
| `npm run content:check` | 終了コード0。「N件の課題」「N件の解説」「N件の間違い方を確認しました」。警告が出たら読んで直す |
| `npx vitest run` | すべて PASS（`solutions.test.ts` と `sim/inject.test.ts` が新しい課題も見る） |
| `npx playwright test tests/browser/solutions.spec.ts --trace off` | すべて PASS（「fixture と課題が1対1で対応する」を含む） |
| `npm run mistakes:verify` | すべて PASS |
| `npm run mistakes:stats -- --strict` | 終了コード0。保存庫のある課題に「手薄」が無い |

## Review Focus

1. **教えていないが正しい書き方**（`const`、`forEach`、`for...of`、テンプレート文字列、三項演算子、`if (h > 6 && h <= 8)`、`<input type="button" id="add">`、`</input>`）で書いた提出が減点されない。→ Task 5〜7 で各課題に `correct` として入れる。
2. **Chromium が直す HTML**（`tr` を書かずに `td` を並べる、`</tr>` の書き忘れ、`tbody` の自動の挿入）は、Chromium の数え方でラベルが付き、`table > tr` のような常に0になるセレクタを使わない。→ Task 1 の `dom`、Task 5 の html-04 の保存庫。
3. **確かめ方の「試してから元に戻す」を戻し忘れた提出**（`>=` のまま、配列に `100` を足したまま）が `output` で減点され、`explain` が「元に戻す」を指す。→ Task 6（js-04）、Task 7（js-05・mini-02）。
4. **答えの数をコメントに書いた提出**（`// 合計は2930円になるはず`）は、`no-hardcode` に当たらない（`regex` はコメントを除く）。→ Task 7（js-05）に `correct` として入れる。
5. **3つのタブで、書くタブをまちがえた提出**（JS を HTML タブ、CSS タブに `<style>` ごと、JS タブに `<script>`）が、Chromium の結果どおりのラベルになり、`explain` がタブの名前を言う。→ Task 7（mini-02）。

---

### Task 1: 7日目（day7-form-table、html-03-form、html-04-table）

**Files:**
- Create: `content/lessons/day7-form-table.md`、`content/assignments/html-03-form.yaml`、`content/assignments/html-04-table.yaml`、`tests/fixtures/solutions/html-03-form.json`、`tests/fixtures/solutions/html-04-table.json`

**Interfaces:**
- Produces: 解説 id `day7-form-table`（day 7、order 0）。課題 `html-03-form`（order 1、10点、`write_in: html`）、`html-04-table`（order 2、10点、`write_in: html`）。Task 5 がこの基準 id を使う: html-03 は `has-item`・`has-price-number`・`has-button`・`label-item`・`label-price`・`reflection`、html-04 は `has-table`・`has-th`・`rows`・`td-count`・`reflection`。

- [ ] **Step 1: 模範解答の fixture を先に置く。** 2つの JSON を書く。html-03 は初期コードの `<h1>出費メモ</h1>` と `<!-- ここに書きます -->` を残し、`label`（`for` で結ぶ形）・`input#item`・`input#price[type="number"]`・`button#add[type="button"]`。html-04 は見出しの行（`th` で「日付」「時間」）と3日分以上の行。`run.dom.selectorCounts` は spec §5.3 の各 `html_has` のセレクタの Chromium での数（html-04 は `tbody` が足された後の数）。
- [ ] **Step 2:** `npx playwright test tests/browser/solutions.spec.ts --trace off -g "1対1"` → FAIL（課題が無い）。
- [ ] **Step 3: 解説を書く。** spec §5.4 の day7-form-table の行: 入力欄（`input`、`type`）／名札（`label`、`for` と `id`、はさむ形）／ボタン（`button type="button"`。「まだ押しても何も起きません。14日目に動かします」）／表（`table`・`tr`・`th`・`td`）。例は「読んだ本」の入力欄と読書の記録の表。`type="number"` の欄に文字を打つとどうなるか、を試す例を入れる。
- [ ] **Step 4: 課題を書く。** spec §5.3 の html-03・html-04 のとおり（目標・初期コード・課題文の要点・確かめ方・基準・考察）。html-03 は1日2問の1問目なので小さく（15分ほど）。html-04 には「この例の日付をそのまま使わず、自分で決めた日を書きます」を入れる。`html_has` のセレクタは spec の表の文字そのまま（`label[for="item"], label #item` など）。
- [ ] **Step 5:** 確かめのコマンドをすべて通す。solutions.spec の新しい2件が PASS。
- [ ] **Step 6:** コミット `content: 7日目の解説と課題`。

### Task 2: 8日目（day8-layout、css-03-layout）

**Files:**
- Create: `content/lessons/day8-layout.md`、`content/assignments/css-03-layout.yaml`、`tests/fixtures/solutions/css-03-layout.json`

**Interfaces:**
- Produces: 解説 `day8-layout`（day 8、order 0）。課題 `css-03-layout`（order 1、10点、`write_in: css`）。基準 id: `row-display`・`row-flex`・`row-gap`・`border`・`reflection`。
- `row-gap` と `border` の `css_has` の `property` の一覧（spec §6 でビルダーに任せたもの）は、この形に決める:
  - `row-gap`: `[gap, column-gap, margin, margin-left, margin-right]`（selector なし）
  - `border`: `[border, border-width, border-style, border-top, border-bottom, border-left, border-right]`（selector なし）
  - mini-02（Task 4）の `border` も同じ一覧を使う。

- [ ] **Step 1: fixture を先に置く。** html は初期コード（`<div class="row">` に label・input・button、`<table>` に見出しと3行）と同じ。css は `/* ここに書きます */` を残し、`.row { display: flex; gap: 8px; }` と `table, th, td { border: 1px solid #999; }`。`run.dom.cssDecls` は `probesFor` が出す組すべてを手で書く（`(".row","display")` とその `(null,"display")`、各プロパティの `null`）。
- [ ] **Step 2:** `npx playwright test tests/browser/solutions.spec.ts --trace off -g "1対1"` → FAIL。
- [ ] **Step 3: 解説を書く。** spec §5.4 の day8-layout の行: `class` と `.名前` のセレクタ（「class は名札、id は背番号」）／`display: flex` で横に並べる／`gap`／表の枠線と `border-collapse`。`border: 1px` だけでは線が出ない（線の種類 `solid` が要る）ことを例で見せる。例は本の一覧。
- [ ] **Step 4: 課題を書く。** spec §5.3 の css-03-layout のとおり。確かめ方は「1. 何も書かずに実行 → 2. `display: flex;` だけ足す → 3. `gap` を足す」の番号つき。`row-flex` は `regex` css `"display\\s*:\\s*(inline-)?flex\\b"`、`no_match`。
- [ ] **Step 5:** 確かめのコマンドをすべて通す。
- [ ] **Step 6:** コミット `content: 8日目の解説と課題`。

### Task 3: 9日目（day9-if、js-04-if）

**Files:**
- Create: `content/lessons/day9-if.md`、`content/assignments/js-04-if.yaml`、`tests/fixtures/solutions/js-04-if.json`

**Interfaces:**
- Produces: 解説 `day9-if`（day 9、order 0）。課題 `js-04-if`（order 1、10点、`write_in: js`）。基準 id: `output`・`uses-if`・`uses-loop`・`no-hardcode`・`reflection`。
- 「繰り返しの regex」（Task 4 でも使う）: `regex` js `"\\b(for|while)\\s*\\(|\\.forEach\\s*\\("`、`no_match`。

- [ ] **Step 1: fixture を先に置く。** `// ここに書きます` を残し、`for (let h = 5; h <= 9; h++)` の中で `if (h > 8)` / `else if (h > 6)` / `else`。`run.logs` は spec の5行そのまま（`5時間は休憩なし` … `9時間は休憩1時間`）。`dom` は書かない。
- [ ] **Step 2:** `npx playwright test tests/browser/solutions.spec.ts --trace off -g "1対1"` → FAIL。
- [ ] **Step 3: 解説を書く。** spec §5.4 の day9-if の行: `if`／`else`／`else if`／比べる記号（`>` `>=` `<` `<=` `===` `!==`）／`=` と `===` のちがい。例は「ページ数で本の厚さを分ける」。境目の数（ちょうど境目のページ数）を1つずつ試す `try-js` を入れる。条件を上から順に見て、最初に合ったところだけ動くことを説明する。
- [ ] **Step 4: 課題を書く。** spec §5.3 の js-04-if のとおり。「超える」は「その数を入れない」と言い換える。`uses-if` は `js_uses` `[IfStatement, ConditionalExpression]`。`no-hardcode` は `regex` js `"console\\.log[\\s\\S]*console\\.log[\\s\\S]*console\\.log[\\s\\S]*console\\.log"`、`match`。確かめ方 2.「`>` を `>=` に変えて実行し、どの行が変わるか見て、元に戻す」。
- [ ] **Step 5:** 確かめのコマンドをすべて通す。
- [ ] **Step 6:** コミット `content: 9日目の解説と課題`。

### Task 4: 10日目（day10-array、js-05-array、day10-review、mini-02-shift）

**Files:**
- Create: `content/lessons/day10-array.md`、`content/lessons/day10-review.md`、`content/assignments/js-05-array.yaml`、`content/assignments/mini-02-shift.yaml`、`tests/fixtures/solutions/js-05-array.json`、`tests/fixtures/solutions/mini-02-shift.json`

**Interfaces:**
- Consumes: Task 2 の `border` の一覧、Task 3 の繰り返しの regex。
- Produces: 解説 `day10-array`（day 10、order 0）、`day10-review`（day 10、order 2）。課題 `js-05-array`（order 1、10点、`write_in: js`、`lesson: day10-array`）、`mini-02-shift`（order 3、20点、`write_in: html`、`lesson: day10-review`、タイトル「ミニ制作2: シフト表のページ」）。基準 id: js-05 は `output`・`uses-push`・`uses-loop`・`no-hardcode`・`reflection`。mini-02 は `has-rows`・`has-th`・`row-input`・`row-button`・`row-display`・`row-flex`・`border`・`output`・`uses-if`・`uses-loop`・`reflection`。

- [ ] **Step 1: fixture を先に置く。**
  - js-05: 初期コードの3行（コメント、`let prices = [480, 1200, 350];`、`// ここに書きます`）を残し、`prices.push(900);`、`for` で1行ずつ、合計を足して `"合計" + total + "円"`。`run.logs` は spec の5行（`480円` … `合計2930円`）。
  - mini-02: html に見出し・表（見出しの行 + 4日分、時間は 5・7・4・9）・`<div class="row">`（label・input・`button type="button"`）。css に `.row` の flex と表の枠線。js は初期コードの3行を残し、`for` の中で js-04 と同じ休憩の分け方、最後に `合計25時間`。`run.dom` は html_has と css_has の全部。
- [ ] **Step 2:** `npx playwright test tests/browser/solutions.spec.ts --trace off -g "1対1"` → FAIL。
- [ ] **Step 3: 解説を書く。**
  - day10-array（spec §5.4）: 配列（`[ ]`）／番号は0から／`length`／`push`／`for` で全部回す／合計の作り方。例は本のページ数の配列。`i <= length` で `undefined` が出る例を `try-js` で動かして見せる。最後に「今日は課題が2つあります。ミニ制作は明日にずれてもかまいません」と書く（spec §5.2）。
  - day10-review: 2週目のふりかえり（入力欄・表・flex・if・配列）と、ミニ制作2の準備。HTML / CSS / JS の3つのタブの役割を表にする。
- [ ] **Step 4: 課題を書く。** spec §5.3 の js-05-array と mini-02-shift のとおり。
  - js-05 は1問目なので小さく。`uses-push` は `regex` js `"\\.push\\(\\s*900\\s*\\)"`、`no_match`。`no-hardcode` は `"(?<![\\w.])2930(?![\\w.])"`、`match`。確かめ方 2. は「`100` を足して実行し、合計が変わるのを見てから、元に戻す」。
  - mini-02 は本文の1行目を Global Constraints の文にする。`has-rows` は `html_has` `table tr` min 5、`row-button` は `.row button, .row input[type="button"]`。考察は spec のとおり（3週目への橋渡し）。
- [ ] **Step 5:** 確かめのコマンドをすべて通す。`content:check` の解説の数が 9 + 5 = 14、課題の数が 8 + 6 = 14。
- [ ] **Step 6:** コミット `content: 10日目の解説と課題`。

### Tasks 5〜7: 保存庫（2問ずつ）

どの Task も同じ手順で、課題だけが変わります。

- **Task 5:** `html-03-form`、`html-04-table`
- **Task 6:** `css-03-layout`、`js-04-if`。あわせて `docs/superpowers/notes/2026-12-04-grader-blind-spots.md` に css-03 の `border: 1px`（線が出ないが `border` は通る）を足す。
- **Task 7:** `js-05-array`、`mini-02-shift`。最後に全体の確かめ（Step 6）を行う。

**Files:** `content/mistakes/<課題id>.yaml` を課題ごとに作る（Task 6 は上の notes も）。ほかは触らない。

**Interfaces:** Consumes: Task 1〜4 の基準 id。保存庫の形は計画2b（`docs/superpowers/plans/2026-12-04-codeship-mistake-bank.md` の Task 1）と同じ（`assignment`、`entries` の `id`・`type`・`html`/`css`/`js`/`reflection`・`hits`・`explain`）。

**入れるもの（各課題、spec §5.3 の「間違いの種」をすべて入れ、そのほかに初心者らしいまちがいを足す）:**
- html-03: `id="Price"`、`for="price"` と `id="Price"` の食いちがい、`type="int"`、`</input>`（correct）、`<form>` で囲む（correct）、`button` の `type` なし（correct）、`label` を使わず文字だけ、`<lable>`、全角の `＝`・`”`、`<input type="button" id="add">`（correct）。
- html-04: `tr` を書かずに `td` だけ、`th` を `td` で書く、行ごとに `table`、`</tr>` 忘れ（correct）、`<tabel>`、列の数が行ごとにちがう（correct）、見出しを `<h2>`、課題文の例の日付をそのまま（`blind-copied-example-date`、`type: correct`）。
- css-03: `row { }`、`#row`、`display: flexbox`、`gap: 8`、`display: flex` を `label` や `input` に、全角の `：`、`border: 1px`（`blind-border-no-style`）、`flex-direction: row` だけ、`border-collapse` だけ。
- js-04: `>=` と `>` の取りちがえ（確かめ方 2. の戻し忘れ）、8 の条件を後ろ、`=>`、`h > 6 && h <= 8`（correct）、`elseif`、`if` を3つ並べる、`if (h = 9)`、半角の空白が後ろ（correct）、全角の空白、全角の `＞`、5行を書き並べる、三項演算子（correct）、`const`（correct）。
- js-05: `i <= prices.length`、`i = 1` から、合計の変数をループの中で作る、`total = prices[i]`、`push` をループの後、初期配列に `900` を書き足す、`"合計", total, "円"`、`console.log(prices)`、`forEach`（correct）、`for...of`（correct）、テンプレート文字列（correct）、`prices.length()`、`console.log("合計2930円")`、確かめ方 2. の `100` の戻し忘れ、`// 合計は2930円` のコメント（correct）。
- mini-02: js-04・js-05 の種のうち、この課題でも起きるもの。配列を `[5, 7, 4, 9, 6]` に書きかえる、JS を HTML タブに書く、JS タブに `<script>`、CSS タブに `<style>` ごと、`hour` の書きまちがい、合計を if の中で足す、`class="Row"`、表が4行。
- spec §5.5 の correct の一覧のうち、その課題で書けるもの（`const`、`forEach`、`for...of`、テンプレート文字列、`<input type="button">`、三項演算子）。

- [ ] **Step 1:** 課題の YAML、その日の解説、`tests/fixtures/solutions/<id>.json` を読む。
- [ ] **Step 2:** その日に着いた初心者になりきって、課題ごとに34件以上書く（あとで捨てられるように）。型は6種以上、本当に正しい `correct` は2〜3件（模範解答と書き方を変える）。上の「入れるもの」をすべて入れる。1件ごとに別のまちがいにし、言葉を1つ変えただけのものは作らない。`explain` は1〜3文、どこを見ればよいかを言い、答えのコードは1行まで。
- [ ] **Step 3:** `npm run mistakes:verify` を回す。落ちたものは、ラベルとコードのどちらがまちがいかを Chromium の結果で決めて直す。きれいな例にならないものは捨てる。課題は変えない。すべて通るまでくり返す。
- [ ] **Step 4:** `npm run content:check` と `npm run mistakes:stats -- --strict` → 終了コード0。この Task の課題が「手薄」でない。
- [ ] **Step 5:** コミット `content: <課題id>, <課題id> の間違い方を追加`。報告に、捨てたエントリ、spec の予想と Chromium のラベルが食いちがったもの、意外だった採点の動きを書く（採点は直さない。見落としは notes に足す）。
- [ ] **Step 6（Task 7 だけ）: 全体の確かめ。** `npm run lint`、`npm run typecheck`、`npx vitest run`、`npm run content:check`、`npm run mistakes:stats -- --strict`、`npx playwright test --trace off`、`npm run build`（環境変数なし）をすべて通す。`mistakes:stats` で新しい6問がどれも30件以上・6種以上・correct 2件以上。`git diff --stat main...HEAD` に `src/`・`scripts/`・`tests/helpers/`・`tests/browser/`・`tests/unit/` の変更が無い。
