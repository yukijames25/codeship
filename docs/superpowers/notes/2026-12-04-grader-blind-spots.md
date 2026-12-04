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

### P2: Japanese-IME specific (full-width space U+3000)

**B1 ⚠FN. The grader treats U+3000 as whitespace in HTML; Chromium does not.**
- node-html-parser and JS `\s` treat U+3000 as whitespace. Chromium does not, and makes it part of the tag name.
- Examples:
  - `<h1　>`, `<li　>` and `<a　href>` are counted as elements but do not exist in Chromium.
  - `</h1　>` satisfies `closes-h1`, while in Chromium the h1 stays open and swallows the `<p>`.
- html-01 and html-02 partly cover this with `no-fullwidth-space-in-tag`. mini-01-profile has no such criterion, so there `<h1　>` should score full marks. That last point is inferred from the criteria and not probed.
- Sources: Task 3 #9 and fix-round 1.

**B2 ⚠FN/⚠FP. The grader treats U+3000 as whitespace in CSS; Chromium does not.**
- ⚠FN: css-02 `padding:　20px` passes `padding-has-unit` (`\s`), but Chromium drops it.
- ⚠FN: `h1　{ … }` passes `css_has`, but the selector matches nothing.
- ⚠FP: css-01 `h1 { color: red;　}` fails `has-color`, although Chromium renders red.
- Note: css-01's own regex avoids this by using `[^\x00-\x7F]`. Use the same approach elsewhere.
- Sources: Task 4 #4/#6, Task 6.

**B3 ⚠FN (minor). `console_equals` uses `trim()`, which strips U+3000.**
- `console.log(i + "　")` (js-01) and a trailing `"歳です　"` (js-03) pass, although the statement says to print only the value.
- Sources: Task 5 #3, Task 6 js-2.

### P3: HTML structure (the parser's error recovery and missing checks)

**C1 ⚠FP. node-html-parser drops content that Chromium keeps.**
- An unclosed `<h1>` followed by an unclosed `<p>` at the end of the input makes `has-p` fire, although Chromium keeps the `<p>` nested in the h1.
- A learner who forgets every closing tag loses 3+1 points instead of 1.
- Sources: Task 3 (dropped entry).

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

**C3 ⚠FP. `has-color` compares the selector as an exact string.** `H1 { color: red; }` loses 5 points. mini's `correct-uppercase-tags` shows that the same idea is accepted there for HTML and properties, so the behavior is inconsistent between checks. Source: Task 4 #3.

### P4: wording and edge cases

**D1 ⚠FP. css-01 `color-value-english` scans the whole CSS.** It flags a `background-color: 黄色` in another rule, and `color: red /* 赤 */;`. Source: Task 4 #2.

**D2 ⚠FN. js-02 hard-coded subtotals pass.** `let total = 360 + 300;` scores 10/10, because only `660` is banned. Source: Task 5 #1.

**D3 ⚠FP (message only). The js-03 `uses-let` and js-02 `uses-variable` messages don't match the real mistake.**
- `let age = "4"` and `let 名前 = "ミケ"` are told 「let で作った変数に入れていない」. The real issue is the type, or the half-width name rule.
- The deduction is intended. The condition and explain text should name the real rule.
- Source: Task 5 #5.

**D4 ⚠FN. `no-while` misses `do { } while`.** The check looks only for `WhileStatement`. Source: Task 6 js-3.

**D5 ⚠FP (rare). The runner returns output after 300ms.** A `setInterval` loop that prints 1..10 is cut off at 3 lines. This is off-syllabus. Source: Task 6 js-4.

**D6 ⚠FN (low). `uses-plus` accepts any `BinaryExpression`.** A template literal plus one stray `+` passes. Source: Task 5 #6.

**D7 ⚠FP (low). `has-space` and `padding-has-unit` allow only the listed longhands and units.** They reject `margin-block`, `pt` and `calc()`. That is acceptable for the syllabus. Source: Task 4 #7, Task 6 mini-5.

### Listed as (ok), so nobody "fixes" them

- U+3000 between JS tokens is legal JS whitespace (js-01 `correct-fullwidth-space-in-code`). The grader is right, and only the explain needs work (I-3).
- Uppercase HTML tags and uppercase CSS property names pass (mini `correct-uppercase-tags`).
- The `background:` shorthand is rejected by css-02. This is intended, because the statement asks for `background-color`.
- A `<style>` tag in the CSS tab: the grader and Chromium agree.
- Japanese variable names fail `uses-let` and `uses-variable`. The rule is intended, and only the wording needs work (D3).

---

