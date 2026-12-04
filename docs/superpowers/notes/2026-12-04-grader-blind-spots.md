# 採点の見落とし一覧（計画2b の最終レビューより）

計画2b（間違い方の保存庫）を作る中で見つかった、採点プログラムの弱点。次の計画で直す候補。

These come from the task 3–6 reports and from this review's own reading. Each item names the check that causes it, the evidence, and the assignments affected.

How to read the marks:
- **⚠FP**: false feedback today. Working or mostly working code loses points, or the message names a mistake the learner did not make.
- **⚠FN**: false feedback today. A page or output that is broken in Chromium gets full marks, so the learner is told they're done.
- **(ok)**: the behavior is acceptable or intended. It is listed so a later plan does not "fix" it by accident.

Priority is how often beginners will hit it, times how misleading the feedback is.

### P1: fix first (common beginner input, misleading message)

**A1 ⚠FP. A JS parse error fails every AST check.**
- Cause: `jsNodeCheck` returns violated for both `js_uses` and `js_not_uses` when parsing fails.
- Symptoms:
  - js-01: 「while 文を使っている」 for code that has no `while`.
  - js-03: 「`+` でつないでいない」 for code that uses `+`.
  - A single full-width `；` costs 4–6 extra points with a wrong message.
- Seen in: js-01 (7 bank entries), js-03 (7 bank entries).
- Fix idea: when parsing fails, AST checks return `pending` or "ok with note", and let `output` carry the deduction. Or add one explicit 「構文エラー」 judgment.
- Sources: Task 5 #4, Task 6.
- 計画3の結果: 直した（計画3 Task 5）。構文エラーのときは、acorn-loose で読み取れたところを判定し、「構文エラーがあるので、読み取れたところで判定しました」という注を付ける。減点は `output` だけになる。

**A2 ⚠FP. One CSS parse error fails every `css_has` check in the file.**
- Cause: postcss throws on things Chromium recovers from, such as a missing final `}` or an extra trailing `}`.
- Symptoms:
  - css-01, css-02 and mini: a missing last `}` makes 実行結果 look perfect but deducts `has-color` (and `has-background-color`/`has-padding`). This is a very common slip.
  - css-02: `padding：20px;` also deducts `has-background-color`, although the background still shows.
  - mini: `p { padding：10px; }` deducts `has-color` for a separate, correct `h1` rule.
  - mini: with a missing `}` in the middle, the grader result is the reverse of the truth (`has-color` violated, `has-space` ok, while Chromium nests the rule).
- Seen in: css-01 and css-02 (3 bank entries kept by ruling), plus mini probes (dropped).
- Fix idea: use a tolerant parse (postcss-safe-parser, already common) or match per rule. Even better, read computed styles from the runner's iframe.
- Sources: Task 4 #4/#5, Task 6 dropped 1–3.
- 計画3の結果: 直した（計画3 Task 4）。ブラウザが読んだ CSS（CSSOM）の値を見るので、最後の `}` が無くても、`}` が余っていても、ブラウザと同じ結果になる。ブラウザが捨てた宣言（`padding：10px;` など）は、「`…` はブラウザに読まれませんでした」と注を付けて減点する。

**A3 ⚠FP. Regex checks read comments, but lessons teach learners to write memos.**
- False positives:
  - js-01 `one-log`: a memo such as `// console.log で表示する` plus one real call is flagged as 「何回も書いている」.
  - css-02 `padding-has-unit`: a note like `/* padding: 内側の余白 */` is flagged.
- False negatives (⚠FN):
  - mini `has-space` is satisfied by `/* p { padding: 10px; } はあとで */`.
  - html-01 `closes-h1` is satisfied by a commented-out `</h1>`, which is why `misconception-written-in-comment` doesn't get it.
  - js-02 `uses-variable` is satisfied by `// let total = …`.
- Fix idea: strip comments (`<!-- -->`, `/* */`, `//`) before every regex check.
- Sources: Task 3 #5, Task 4 #7, Task 5 #7, Task 6 js-1 and mini-4.
- 計画3の結果: 直した（HTML は計画3 Task 3、CSS は Task 4、JS は Task 6）。正規表現の判定は、コメントを取りのぞいてから読む。`reflection` は、学習者の文なので取りのぞかない。JS に全角の `；` などの構文エラーがあって字句解析に失敗したときは、acorn-loose でコメントを見つけ直して取りのぞく（最終レビュー C1）。acorn-loose でも読めないときだけ、そのまま照合する。

**A4 ⚠FN. CSS values are never checked for validity.**
- Examples:
  - css-01 `color-value-english` accepts any ASCII: `"red"`, `light blue`, `rad`.
  - css-02 has no value check at all, so `background-color: 黄色;` scores full marks with no background.
  - `margin: 10;` (no unit) passes mini `has-space`.
  - `color: red；` passes postcss in mini.
  - A missing `;` between declarations passes mini `has-space`, although Chromium drops both declarations.
  - `padding: 0;` passes.
- Fix idea: computed-style checks in the runner (the iframe already exists), or an allowlist of taught values and units.
- Sources: Task 4 #1/#8/#10, Task 6 mini-6/7/8.
- 計画3の結果: 直した（計画3 Task 4）。ブラウザが捨てた値（`rad`、`黄色`、単位の無い `10`、全角の `；`、`;` の抜け）は、値が空として扱われて減点される。残る点: `padding: 0;` のようにブラウザが受け入れる値は、そのまま通る（ブラウザの表示と同じなので、直さない）。

### P2: Japanese-IME specific (full-width space U+3000)

**B1 ⚠FN. The grader treats U+3000 as whitespace in HTML; Chromium does not.**
- node-html-parser and JS `\s` treat U+3000 as whitespace. Chromium does not, and makes it part of the tag name.
- Examples:
  - `<h1　>`, `<li　>` and `<a　href>` are counted as elements but do not exist in Chromium.
  - `</h1　>` satisfies `closes-h1`, while in Chromium the h1 stays open and swallows the `<p>`.
- html-01 and html-02 partly cover this with `no-fullwidth-space-in-tag`. mini-01-profile has no such criterion, so there `<h1　>` should score full marks. That last point is inferred from the criteria and not probed.
- Sources: Task 3 #9 and fix-round 1.
- 計画3の結果: 直した（計画3 Task 3）。要素の数は、ブラウザが読んだ結果（`dom.selectorCounts`）を使う。`<h1　>` は要素として数えず、`closes-h1` も `</h1[ \t\r\n]*>` にした。mini-01-profile も、同じ仕組みで直った。

**B2 ⚠FN/⚠FP. The grader treats U+3000 as whitespace in CSS; Chromium does not.**
- ⚠FN: css-02 `padding:　20px` passes `padding-has-unit` (`\s`), but Chromium drops it.
- ⚠FN: `h1　{ … }` passes `css_has`, but the selector matches nothing.
- ⚠FP: css-01 `h1 { color: red;　}` fails `has-color`, although Chromium renders red.
- Note: css-01's own regex avoids this by using `[^\x00-\x7F]`. Use the same approach elsewhere.
- Sources: Task 4 #4/#6, Task 6.
- 計画3の結果: 直した（計画3 Task 4）。CSS は、ブラウザが適用した値で判定する。`padding:　20px` は捨てられて減点され、`h1 { color: red;　}` は読まれて減点されない。

**B3 ⚠FN (minor). `console_equals` uses `trim()`, which strips U+3000.**
- `console.log(i + "　")` (js-01) and a trailing `"歳です　"` (js-03) pass, although the statement says to print only the value.
- Sources: Task 5 #3, Task 6 js-2.
- 計画3の結果: 直した（計画3 Task 6）。`console_equals` の前後を削るのは、半角の空白・タブ・改行だけにした。

### P3: HTML structure (the parser's error recovery and missing checks)

**C1 ⚠FP. node-html-parser drops content that Chromium keeps.**
- An unclosed `<h1>` followed by an unclosed `<p>` at the end of the input makes `has-p` fire, although Chromium keeps the `<p>` nested in the h1.
- A learner who forgets every closing tag loses 3+1 points instead of 1.
- Sources: Task 3 (dropped entry).
- 計画3の結果: 直した（計画3 Task 3）。要素の数をブラウザの読み方で数えるので、閉じていない `<h1>` の中の `<p>` も、ブラウザと同じに数える。

**C2 ⚠FN. Some HTML structure mistakes are not caught.**
- html-01:
  - name and greeting swapped,
  - `<p>` nested in `<h1>` (the greeting shows at h1 size, and the statement mentions this symptom),
  - `</h1>` written before the name,
  - empty `<h1></h1><p></p>`.
- html-02:
  - `<a href="https://x>` with no closing `"`,
  - `href="https：//…"` (only the prefix is checked),
  - one `<ul>` per item. This last one is arguably (ok).
- Sources: Task 3 #1–4, #7, #8, #10.
- 計画3の結果: 一部を直した、残りは残した。
  - 直した（計画3 Task 3）: html-01 の `<p>` が `<h1>` の中に入っているもの（`p-inside-h1`、1点）と、html-02 の `https：//`（`a[href^="https://"]`）。
  - 残した: 名前とあいさつの入れかえ、名前の前に `</h1>` を書くもの、空の `<h1></h1><p></p>`（初心者がまず作らず、基準が増えると画面が長くなるので、基準は足さない）、`<a href="https://x>` の `"` 抜け、項目ごとに `<ul>` を分けるもの（計画3の対象外）。

**C3 ⚠FP. `has-color` compares the selector as an exact string.** `H1 { color: red; }` loses 5 points. mini's `correct-uppercase-tags` shows that the same idea is accepted there for HTML and properties, so the behavior is inconsistent between checks. Source: Task 4 #3.
- 計画3の結果: 直した（計画3 Task 4）。セレクタをブラウザに渡して判定するので、`H1 { color: red; }` も満点になる。

**C4 ⚠FN. 2週目の html-03・html-04 で、採点が見ない形（計画6a Task 5）。** 保存庫には `blind-` の `correct` として入れた。
- html-03 `label-item`・`label-price` は、`label[for="…"]` があれば、その `for` がどの欄とも結ばれていなくても通る。今は `has-item`・`has-price-number` が壊れた `id` を拾うので減点の数は合うが、名札が結ばれているかは見ていない。
- html-03: 1つの `<label>` で品名と金額の両方の欄をはさむと、`label #price` が合うので満点になる。ブラウザでは名札は最初の欄（品名）としか結ばれず、「金額」を押すと品名の欄にカーソルが入る（`blind-one-label-wraps-both`）。
- html-04: 1行ごとに別の `<table>` を作っても、`table tr`・`table th` はページ全体で数えるので満点になる。表が4つに分かれ、列のはばがそろわない（`blind-table-per-row`）。
- html-04: 日付と時間を別々の `<tr>` に1マスずつ入れても、`tr` が4つ以上・`td` が6つ以上で満点になる。「時間」の列が空になる（`blind-one-cell-per-row`）。
- html-04: 解説の3列の読書の表に1行足しただけでも満点になる。列の数と中身を見ていない（`blind-copied-lesson-table-plus-row`）。
- html-03 `misconception-submit-button`: `<input type="submit" id="add">` は `has-button` で2点減るが、`<form>` の外では型なしの `<button>` も同じ動きをするので、`correct-button-without-type` は満点になる。仕様の selector（`button`）で決めた課題の約束で、見落としではない。14日目（6c）でこの差を「正しくない」と読まないこと。
- html-03 `blind-starter-h1-deleted`: 最初から入っている `<h1>出費メモ</h1>` を消しても満点になる。採点に関係なく、残すのは見出しのためだけ（M5）。
- html-04: `＜tr＞`（全角）は、ブラウザが `tr` を補うので満点になるが、表の上に `＜tr＞＜/tr＞` の文字が出る（`blind-fullwidth-brackets-tr`）。

**C5 ⚠FN. 2週目の css-03・js-04 で、採点が見ない形（計画6a Task 6）。** 保存庫には `blind-` の `correct` として入れた。
- css-03 `border`: `table, th, td { border: 1px; }` は、ブラウザが `border: 1px` を受け入れる（線の種類は `none`）ので、`border` の値が空にならず満点になる。線は出ない。解説の「表の枠線と border-collapse」がこの形を最初に見せているので、写した学習者がそのまま提出しやすい（`blind-border-no-style`）。直す案: 線の種類（`border-top-style` など）が `none` 以外かを見る。
- css-03 `border`: `table { border: … }` だけで `th`・`td` に書かなくても満点になる。線は表の外側だけに出て、マスのまわりには出ない（`blind-border-table-only`）。`css_has` にセレクタが無く、どの規則の `border` でも通るため。
- css-03 `row-gap`: セレクタを見ないので、`input { gap: 8px; }` や `.row { margin: 8px; }`（行の外側の余白）でも通る。欄とボタンの間はあかない（`blind-gap-on-input`、`blind-margin-on-row-box`）。`row { gap: 8px; }` や `．row { gap: 8px; }`（全角の `．`。ブラウザは `．row` というタグ名のセレクタとして受け入れる）の `gap` も、どこにも届かないのに通る（この2つは `row-display` で減点されるので、保存庫では `blind-` にしていない）。
- css-03 `row-display`: 結果を集めるスクリプトの `normSelector`（`src/lib/runner/srcdoc.ts`）がセレクタを小文字にするので、`.Row { display: flex; }` が `.row` と同じに扱われて満点になる。ブラウザ（標準モード）は class の大文字・小文字を区別するので、`.Row` は `class="row"` に届かず、縦のまま（`blind-capital-row-class`）。小文字にするのはタグ名（C3 の `H1`）のためで、class と id の名前は小文字にしてはいけない。mini-02-shift の `row-display` も同じ形になる（Task 7 で確かめた。C6）。 計画6bの結果: 直した（Task 2）。class と id の名前は小文字にしない。`.Row` は `row-display` で減点される。
- css-03 `row-flex`: 正規表現が大文字・小文字を区別するので、`display: Flex;` は Chromium では flex として動くが、`row-flex` で減点される（めったに起きない。M2）。直すなら `flags: i` の1行だが、6a では基準を変えない。mini-02 の `row-flex` も同じ。
- css-03 `blind-starter-comment-deleted`: 最初の `/* ここに書きます */` を消しても満点になる（5日目の解説も「消してもよい」と言っている）。
- css-03 `misconception-flex-on-label-input`: `label, input { display: flex; }` のように、`.row` 以外の規則に `display: flex;` を書いても、`row-flex` は規則のセレクタを見ないので通る。減点は `row-display` だけ。
- js-04 `output`: `if (h === 9) … else if (h === 7 || h === 8)` のように時間ごとに `===` で書いても、5〜9 では出力が同じなので満点になる。課題文の「超える」を `>` で書く決まりは見ていない（`blind-equals-each-hour`）。
- js-04 `output`: 行の終わりの半角の空白（`"時間は休憩なし "`）は、`console_equals` が半角の空白を削るので満点になる（B3 の直しのとおりで、決めたふるまい。`blind-trailing-half-space`）。全角の空白は減点される。

**C6 ⚠FN. 2週目の js-05・mini-02 で、採点が見ない形（計画6a Task 7）。** 保存庫には `blind-` の `correct` として入れた。
- mini-02 `row-display`: C5 の `.Row` の形は、mini-02 でも同じだった。CSS が `.Row { display: flex; }`、HTML が `class="row"` だと、`row-display` は通るが、行は縦のまま（`blind-capital-row-selector`。Chromium の `getComputedStyle` で `block` を確かめた）。逆に HTML が `class="Row"`、CSS が `.row` のときも、`css_has` は CSS の規則だけを見るので `row-display` は通る（行は縦のまま）。こちらは `row-input`・`row-button` で減点されるので `blind-` にしていない（`misconception-capital-row-class`。全角の `class=”row”` も同じ）。 計画6bの結果: 直した（Task 2）。class と id の名前は小文字にしない。`.Row` は `row-display` で減点される。
- mini-02 `row-flex`: `misconception-display-on-children`（`label, input, button { display: flex; }`）も、C5 の css-03 と同じ仕組みで `row-flex` を通り、減点は `row-display` だけになる。
- mini-02 `border`: css-03 と同じく、`border: 1px;` は線が出ないのに満点（`blind-border-no-style`）。
- mini-02 `output`: 条件を `>=` で書いても、配列 `[5, 7, 4, 9]` に境目の 6 と 8 が無いので、出力は同じで満点になる（`blind-gte-instead-of-gt`）。js-04 と違い、確かめ方に `>=` を試す手順が無いので、学習者は気づけない。直す案: 境目の数を入れた配列でも動かす（計画6b 以降の `run_steps` など）。
- js-05・mini-02 `no-hardcode`: 合計を `let total = 480 + 1200 + 350 + 900;`（mini-02 は `5 + 7 + 4 + 9`）のように、配列の数を1つずつ書いて足すと、答えの数（2930・25）が出てこないので満点になる（`blind-hardcoded-parts-sum`）。D2 で js-02 だけ直した形と同じ。js-05 では確かめ方の 2.（`100` を足す）で合計が変わらないので、正直な考察なら `reflection` で気づける。直す案: 配列の数をそのまま足した式も見る。
- mini-02 td-count・no-fullwidth-space-in-tag: r3 で `<td　>` の表が壊れても 20/20 だった（F3）。計画8 Task 6 で、html-04 と同じ `table tr td` の数（8以上）と、タグの中の全角の空白の検査を足した。保存庫は `fullwidth-space-in-td`。
- mini-01 has-list: `<li>カレー<li>` は、ブラウザが空の `<li>` を1つ補うので、点が1つ増えて見えるのに満点（r3 の F4。`blind-li-missing-slash`）。基準は変えない。
- mini-02 の deduct の合計は、いまは 23 点（配点は 20 点）。`td-count`（1）と `no-fullwidth-space-in-tag`（2）を足したため。すべてを同時に外すことはまれなので、このままにした。

**C7 ⚠FN. 3週目の js-07-function で、採点が見ない形（計画6c Task 6）。** 保存庫には `blind-` の `correct` として入れた。
- js-07 `output`・`defines-pay`・`uses-return`: `function pay(hours)` と `return` を書いても、`for` の中で `pay(...)` を呼ばずに `wage * shifts[i].hours` を直接書くと、出力が同じなので満点になる（`blind-pay-not-used`）。関数を作っただけで使っていない。確かめ方の 2.（`wage` を変える）でも全部の行が変わるので、考察でも気づきにくい。直す案: 定義の外に `pay(` の呼び出しがあるかを見る。
- js-07 `no-hardcode`: `function pay(hours) { return 1100 * hours; }` のように `pay` の中に時給の 1100 を直接書くと、5500・7700・4400・17600 は出てこないので満点になる（`blind-wage-written-in-pay`）。確かめ方の 2. で `wage` を変えても行が変わらないので、正直な考察なら気づける。

**C8 ⚠FN. 3週目の js-09-event で、採点が見ない形（計画6c Task 7）。** 保存庫には `blind-` の `correct` として入れた。
- js-09 `adds-first`・`adds-second`・`total-number`: `render` で `list.textContent = ""` を書かないと、押すたびに行が重なる（ジュースが2回出る）が、`text_includes` は最後の画面に文字があるかしか見ないので満点になる（`blind-list-not-cleared`）。ミニ制作3の考察で拾う。
- js-09 同じ3つ: 入力欄を読まず、答えの文字（`ジュースに150円パンに200円`、`合計350円`）をそのまま書いても満点になる（`blind-hardcoded-lines`）。台本の入力が固定なので見分けられない。直す案: 台本の値を変えた2本目を足す（実行の仕組みの変更が要るので、今回は見送り）。

**C9 ⚠FN. 3週目の mini-03-expense で、採点が見ない形（計画6c Task 8、最終レビューで台本を直した）。** 保存庫には `blind-` の `correct` として入れた。
- 台本は、最終レビューの裁定で「足す → 足す → 読み込み直す → 全部消す → **読み込み直す** → 足す → 読み込み直す」になった（`click: "#clear"` の直後に `reload: true`。確かめ方 3. と同じ）。`restores` と `clear-and-total` は最後の画面だけを見る。
- 台本の直しで捕まるようになったもの（`blind-` から外し、ふつうの型にした）: 「全部消す」が配列だけを空にして保存を消さない（`clear-array-only`）、`removeItem` の名前がちがう（`clear-remove-wrong-key`）、`removeitem` の綴りまちがい（`typo-removeitem-case`）。どれも読み込み直すと前の2件が戻り `合計430円`。`getItem` の `null` を守らない読み込み（`no-null-guard`）も、消したあと読み込み直すと `null.length` で落ちる（`restores`・`clear-and-total`）。
- 台本の直しで見えなくなったもの（ふつうの型から `blind-` にした）: 「全部消す」で `removeItem` はするが `expenses = [];` を忘れる（`blind-clear-forgot-empty-array`）、`expenses = null;` で空にする（`blind-clear-sets-null`）。消したあとすぐ読み込み直すので、配列が保存（空）から作り直されて直る。足してから読み込み直すと `合計430円` やエラーになる。直す案: 消したあと「足す → 読み込み直す」の前に、もう1件「足す」を入れたい（ただし、保存を消し忘れる形と両方を最後の画面で捕まえる並びは、`reload` 3回の上限の中では見つからなかった）。確かめ方の手順でも気づけない（3. の「実行」で、配列が空の保存から作り直されるため）。
- 「全部消す」のあと `render()` を呼ばない（`blind-clear-no-render`）: 次の読み込み直しで直る。直す案: 消した直後の画面を見る判定（実行の仕組みの変更が要る）。
- 合計の `total` を最後の1件の金額にする、`total` を `render` の外に書く（`blind-total-last-price-only`・`blind-total-not-reset`）: 最後が1件だけなので通る。js-09・js-10 の `total-number`・`total` で先に捕まえている。直す案: 消したあと2件足す（手の数と `reload` の上限の中で、上の直す案といっしょに考える）。
- `<form>` で囲み `type` を書かないボタン（`blind-form-submit`）: 実行する場所ではフォームの送信が止められ、ページは読み込み直されない。本物のブラウザでは読み込み直されるが、保存してから読み込み直すので、ほぼ動く。直す案: なし（B2 の決まりどおり）。
- CSS の最後の `}` が無い、どの部品にも合わないセレクタ（`blind-css-missing-brace`・`blind-css-selector-matches-nothing`）: `css_has` は書かれた宣言を見るので通る。mini-01 の既知の見落とし（`fullwidth-space-in-selector`）と同じ。直す案: 宣言が、HTML のどれかの部品に届いているかを見る。
- `localStorage["expenses"]` と `localStorage.expenses`: 本物のブラウザでは使えるが、この画面の保存は `setItem`・`getItem`・`removeItem` で書くもので、`undefined` になって落ちる（js-10 の `off-syllabus` で入れた）。`sessionStorage` も、「実行」を押し直すと残らない。最終レビューの裁定で、day15-storage の解説（「codeship で使う書き方」）と js-10 の restores-first の explain に、この決まりをはっきり書いた。

**C10 ⚠FN. 3週目の js-06-object・js-08-dom で、採点が見ない形（計画6c Tasks 6・7、最終レビューで記録）。** 保存庫には `blind-` の `correct` として入れた。
- js-06 `no-hardcode`: `let total = 600 + 220 + 150 + 130;` のように金額を1つずつ書いて足すと、1100 が出てこないので満点になる（`blind-hardcoded-parts-sum`。C6 の js-05・mini-02 と同じ形）。直す案: C6 と同じ。
- js-08 `no-hardcode`・`shows-items`・`shows-total`: 行の文字と合計の式に金額を自分で書く（`"電車に220円"`、`600 + 220 + 150`）と、970 が出てこないので満点になる（`blind-literal-sum-and-lines`）。確かめ方の 2.（1件足す）で画面が変わらないので、正直な考察なら気づける。直す案: C6 と同じ。
- js-08 `shows-items`: `li` を作らず、`#list` の `textContent` に `+` で全部つなぐと、3行が1行につながるが、`text_includes` は文字があるかしか見ないので満点（`blind-textcontent-plus`）。直す案: `#list li` の数を見る（`html_has` は HTML タブしか見ないので、実行後の DOM の数を見る判定が要る）。
- js-08 `shows-items`: `li` を `document.body` に入れる（`ul` の外。点が付かない。`blind-append-to-body`）、`ul` の中に `ul` を入れる（`blind-ul-instead-of-li`）も、文字があるので満点。直す案: 上と同じ（実行後の `#list li` の数）。
- js-08 `shows-items`・`shows-total`: `document.body.innerHTML = …` でページ全体を書きかえると、見出しの「出費メモ」が消えるが満点（`blind-body-innerhtml`）。直す案: 実行後に `h1` が残っているかを見る。
- js-06 `uses-push`（⚠FP、直した）: 正規表現が `\.push\(\s*\{` だったので、`let snack = {…}; expenses.push(snack);` という正しい答えが減点されていた。最終レビューの裁定で `\.push\(` に広げ、保存庫の `misconception-push-variable` を `correct-push-variable` にした（`push([…])`・`push("おやつ", 130)` は `output` だけで減点）。
- js-08 `shows-items`・`shows-total`: `document.write` で `<li>…</li>` と合計を書くと、`#list` と `#total` を使わず、`li` は `ul` の外、`#total` は空のままだが、文字があるので満点（`blind-document-write`。最初は `correct-document-write` だったが、正しい答えではないので最終レビューで `blind-` にした）。直す案: 実行後に `#total` の文字と `#list li` の数を見る。

### P4: wording and edge cases

**D1 ⚠FP. css-01 `color-value-english` scans the whole CSS.** It flags a `background-color: 黄色` in another rule, and `color: red /* 赤 */;`. Source: Task 4 #2.
- 計画3の結果: 直した（計画3 Task 4）。`color-value-english` の基準を消し、`has-color` が、ブラウザの読んだ値で判定する。

**D2 ⚠FN. js-02 hard-coded subtotals pass.** `let total = 360 + 300;` scores 10/10, because only `660` is banned. Source: Task 5 #1.
- 計画3の結果: 直した（計画3 Task 6）。`no-answer-number` が 660 だけでなく 360 と 300 も見る。`let total = 360 + 300;` は減点される。

**D3 ⚠FP (message only). The js-03 `uses-let` and js-02 `uses-variable` messages don't match the real mistake.**
- `let age = "4"` and `let 名前 = "ミケ"` are told 「let で作った変数に入れていない」. The real issue is the type, or the half-width name rule.
- The deduction is intended. The condition and explain text should name the real rule.
- Source: Task 5 #5.
- 計画3の結果: 直した（計画3 Task 6）。js-03 `uses-let` と js-02 `uses-variable` の条件と解説に、「半角英字の名前」と「年齢は数で入れる」を書いた。

**D4 ⚠FN. `no-while` misses `do { } while`.** The check looks only for `WhileStatement`. Source: Task 6 js-3.
- 計画3の結果: 直した（計画3 Task 5）。`no-while` は `WhileStatement` と `DoWhileStatement` の両方を見る。

**D5 ⚠FP (rare). The runner returns output after 300ms.** A `setInterval` loop that prints 1..10 is cut off at 3 lines. This is off-syllabus. Source: Task 6 js-4.
- 計画3の結果: 残した: 範囲外（教える内容にない書き方）。

**D6 ⚠FN (low). `uses-plus` accepts any `BinaryExpression`.** A template literal plus one stray `+` passes. Source: Task 5 #6.
- 計画3の結果: 残した: 範囲外（まれで、影響が小さい）。

**D7 ⚠FP (low). `has-space` and `padding-has-unit` allow only the listed longhands and units.** They reject `margin-block`, `pt` and `calc()`. That is acceptable for the syllabus. Source: Task 4 #7, Task 6 mini-5.
- 計画3の結果: 残した: 範囲外（教える内容では十分）。

### Listed as (ok), so nobody "fixes" them

- U+3000 between JS tokens is legal JS whitespace (js-01 `correct-fullwidth-space-in-code`). The grader is right, and only the explain needs work (I-3).
- Uppercase HTML tags and uppercase CSS property names pass (mini `correct-uppercase-tags`).
- A `<style>` tag in the CSS tab: the grader and Chromium agree.
- Japanese variable names fail `uses-let` and `uses-variable`. The rule is intended, and only the wording needs work (D3).

---

### (ok) から外したもの

- css-02 の `background:` の短縮形は、いまは受け入れる（計画3 Task 4）。`background-color` と同じ色がつくので、ブラウザの表示と合わせた。

### 採点の見直しで消したエントリ（relabel の決まり）

ラベルをブラウザの結果に合わせたとき、「違反する基準が1つも残らない」のに `correct` ではないものは、保存庫に置けないので消した。

- mini-01-profile `fullwidth-space-in-selector`（`h1　{ color: teal; }`）: 計画3 Task 4 で消した。ブラウザはこの規則を受け入れる（セレクタ `h1　` はどの要素にも合わないだけ）ので、`has-color` は通る。mini の `has-color` には、「色を、どの要素にも合わないセレクタに書いている」という見落としが残る。
- ほかに、`hits` が空になったエントリは、消さずに `correct` に型を変えて id を残した（css-01 `typo-missing-close-brace`・`typo-extra-close-brace`、css-02 `typo-missing-close-brace`・`copied-background-shorthand`、ほか）。
