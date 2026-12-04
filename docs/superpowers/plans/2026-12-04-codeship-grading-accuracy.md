# 採点の精度（計画3） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the grader from giving learners false feedback. HTML and CSS are judged from what Chromium actually parsed. JS AST checks survive one syntax error. Regex checks ignore comments. Every change is pinned by the mistake bank, which is relabeled to Chromium truth and grows in every task.

**Architecture:**
- The runner iframe collects "DOM facts" for a list of probes derived from the assignment's criteria (`probesFor`): `querySelectorAll` counts, and the values Chromium accepted in the CSS tab's top-level rules (CSSOM). The facts travel in `RunResult.dom`, which is already stored in the jsonb `run_result` column.
- `html_has` and `css_has` use `run.dom` when the fact they need is there, and otherwise fall back to today's node-html-parser / postcss path. That keeps old cached pages working.
- JS stays static. AST checks reparse with acorn-loose when acorn fails. Regex checks run on the text with comments removed. `console_equals` trims ASCII whitespace only.
- Each grading task changes one check family, fixes the assignments that family touches, and relabels and grows those assignments' banks in the same commit, so the branch is green and shippable after every task.

**Tech Stack:** Next.js 16 (App Router), TypeScript, zod 4, acorn + acorn-walk + **acorn-loose 8.5.2 (new)**, node-html-parser, postcss, Vitest, Playwright (Chromium is preinstalled), esbuild.

**Spec:** `docs/superpowers/specs/2026-12-04-grading-accuracy-design.md`. The source list it fixes is `docs/superpowers/notes/2026-12-04-grader-blind-spots.md` (called "the list" below; item ids such as A1 and B2 refer to it).

## Global Constraints

- No DB or SQL changes. `dom` goes into the existing jsonb `run_result`. No migration, and no SQL for Yuki.
- The iframe keeps `sandbox="allow-scripts"` only. Never add `allow-same-origin`. Facts leave the iframe only through the existing `postMessage`.
- The only new dependency is `acorn-loose`, pinned exactly: `npm install --save-exact acorn-loose@8.5.2`. Its only dependency is `acorn ^8.15.0`, which the installed `acorn 8.19.0` satisfies, so `package-lock.json` must gain no other package.
- All learner-facing copy (conditions, explains, notes, bank `explain`) is やさしい日本語の です・ます体. Conditions use the form 「〜している／〜していない」. Bank `explain`: 1–3 short sentences, no answer code longer than one line, and the lesson terms 実行結果 (page), 出力 (console), HTML / CSS / JS タブ.
- Fixed copy from the spec (use exactly):
  - AST note: `構文エラーがあるので、読み取れたところで判定しました（${line}行目）`
  - CSS dropped-value note: `` `${written}` はブラウザに読まれませんでした `` (example: 「`color: rad` はブラウザに読まれませんでした」)
- Bank labels follow Chromium truth: the label is what the learner's code really does in Chromium, or what the code really contains for a source-text rule. Never label to fit the grader. If an entry still disagrees with the truth because of a blind spot this plan leaves open (D5, D6, D7), delete the entry and note it in the list. Do not keep a `# 採点の都合:` comment.
- Yuki's rule: the bank grows with every plan. Every task that changes grading or criteria (Tasks 3–6) must, for each assignment it affects:
  1. relabel the affected entries to Chromium truth, and remove their `# 採点の都合:` comments and any `explain` sentence that excuses the grader;
  2. re-add the entries plan 2b dropped because of grader quirks that this task fixes (listed per task);
  3. add at least 3 new verified entries, each a distinct mistake, not counting the re-adds.
- Model solutions (`tests/fixtures/solutions`) stay at full marks, both with `run.dom` and without it (an old page).
- Bank thresholds stay met: at least 30 entries, 6 types and 2 `correct` per assignment (`npm run mistakes:stats -- --strict`).
- Playwright: always pass `--trace off`. Never run `playwright install`.
- Next.js 16 differs from your training data. Any task that touches `src/app/**` must first read the relevant guide in `node_modules/next/dist/docs/`.
- Out of scope (do not fix): AI grading of the reflection, D5 (`setInterval` cut-off), D6 (`uses-plus` accepts any `BinaryExpression`), D7 (`calc()`, `pt`, `margin-block`), and detecting a tampered `run`.

## Review Focus

1. **An old cached page submits without `dom`, or with `dom` built from older criteria.** The expected behavior is that each check whose fact is missing grades exactly as today. A whole-request 400 or a false violation is wrong. Pinned in Task 3 (`html_has`) and Task 4 (`css_has`): "missing fact → legacy result" tests, and the solutions test without `dom`.
2. **The learner's HTML swallows the runner's `<style>` and `<script>`** (an unclosed `<!--`, `<textarea>` or `<title>`). The expected behavior is that the run still reports, `selectorCounts` is taken at send time, and every `cssDecls` value is `""`, because the CSS really was not applied. Pinned in Task 1 (runner.spec).
3. **The learner's code tampers with the DOM APIs**: an inline `<script>` in the HTML tab that redefines `document.querySelectorAll` or `String.prototype.split`, or JS-tab code that removes the `<style>`. The expected behavior is that the facts are still right, because they are collected with natives captured at collector start and before the JS tab runs. Pinned in Task 1 (runner.spec).
4. **A hostile or oversized `dom` in the request body**: 10,000 entries, a 1 MB value, wrong types, or `"__proto__"` as a selector. The expected behavior is a truncated `dom` or a 400, never a crash or a prototype write. Pinned in Task 1 (request tests).
5. **Chromium serializes a selector differently from the criterion** (`ul>li` becomes `ul > li`, `H1`), or `querySelectorAll` throws on a selector. The expected behavior is no false violation: matching is normalized, and a probe that throws is omitted, so that check falls back to the legacy path. Pinned in Task 1 (runner.spec) and Task 3 (unit).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/runner/dom.ts` (new) | `DomProbes`, `DomFacts` types, `toDomFacts` (sanitizes postMessage data). Browser-safe, no grading imports. |
| `src/config/limits.ts` | DOM size limits. |
| `src/lib/runner/srcdoc.ts` | `RunResult.dom`; the collector snapshots the facts; `buildSrcdoc(files, runId, probes?)`; marks the CSS `<style>`. |
| `src/lib/runner/run-in-iframe.ts` | `opts.probes`; passes `dom` through. |
| `src/lib/grading/probes.ts` (new) | `probesFor(assignment)`, `cssProperties(check)`, `jsNodes(check)`. |
| `src/lib/grading/strip-comments.ts` (new) | `stripComments(text, kind)` for regex checks. |
| `src/lib/grading/checks.ts` | DOM-first `html_has` / `css_has`, acorn-loose, comment stripping, ASCII trim. |
| `src/lib/content/schema.ts` | `html_has.max`, `css_has.property` array, `js_*.node` array. |
| `src/lib/submissions/request.ts` | `dom` validation and limits. |
| `src/app/assignments/[id]/{page,submission-area,workspace}.tsx` | Pass the probes from the server to `runInIframe`. |
| `tests/helpers/browser-runner.ts`, `tests/browser/{mistakes,solutions,runner}.spec.ts` | Run with production probes. |
| `content/assignments/*.yaml`, `content/mistakes/*.yaml`, `tests/fixtures/solutions/*.json` | Criteria, bank, fixtures. |

## How to relabel a bank (used by Tasks 3–6)

- [ ] Run `npm run mistakes:verify`. Each failure prints `missing`, `unexpected`, `logs`, `errors` and (from Task 1) `dom`.
- [ ] For each failing entry, establish the truth independently of the grader. For HTML and CSS, the printed `dom` *is* Chromium's parse. Also reason from the source with HTML/CSS parsing rules: U+3000 is not whitespace in tag names or selectors, an unknown end tag is ignored, a block-level start tag closes an open `<p>`, and a missing `}` nests the rest. For regex and AST rules, read the code as written, ignoring comments.
- [ ] If the grader now matches the truth, edit `hits` and rewrite any `explain` sentence that described the old grader behavior (for example 「構文エラーがあると JS 全体が読めないので…」, or 「CSS を読み取れないため」). Remove the `# 採点の都合:` comment above the entry.
- [ ] If the grader still disagrees with the truth, fix the grader if the cause is in this task's scope. Otherwise delete the entry and add a line to the list (Task 7 collects them).
- [ ] Repeat until verify is green. `grep -n '採点の都合' content/mistakes/<id>.yaml` must print nothing for the task's assignments.
- [ ] Re-adds: recover the old text with `git show <commit>^:content/mistakes/<id>.yaml` where a commit is given, relabel it to the truth, and keep its id unless that id is taken.
- [ ] New entries: at least 3 per affected assignment, each verified green and different in kind from existing ones. Grep the bank first, because the loader rejects whitespace-only variants. Suggested themes are listed per task. Expected `hits` follow the truth rule.

---

### Task 1: Runner collects DOM facts (no grading change)

**Files:**
- Create: `src/lib/runner/dom.ts`, `src/lib/grading/probes.ts`, `tests/unit/grading/probes.test.ts`, `tests/unit/runner/dom.test.ts`
- Modify: `src/config/limits.ts`, `src/lib/runner/srcdoc.ts`, `src/lib/runner/run-in-iframe.ts`, `src/lib/submissions/request.ts`, `tests/unit/submissions/request.test.ts`, `tests/unit/runner/srcdoc.test.ts`, `tests/browser/runner.spec.ts`, `tests/helpers/browser-runner.ts`, `tests/helpers/solutions.ts` (type only), `tests/browser/mistakes.spec.ts`, `tests/browser/solutions.spec.ts`, `tests/fixtures/solutions/*.json` (HTML/CSS ones gain `run.dom`), `tests/fixtures/solutions/README.md`

**Interfaces:**
- Produces (`src/lib/runner/dom.ts`):
  - `interface DomProbes { selectors: string[]; css: { selector: string | null; property: string }[] }`
  - `interface SelectorCount { selector: string; count: number }`
  - `interface CssDeclFact { selector: string | null; property: string; value: string }`. `value` is `""` when no matching top-level rule has an accepted value.
  - `interface DomFacts { selectorCounts: SelectorCount[]; cssDecls: CssDeclFact[] }`
  - `toDomFacts(v: unknown, probes: DomProbes): DomFacts | undefined`. It keeps only entries whose selector/property appear in `probes`, clips values to `MAX_DOM_VALUE_CHARS`, and drops malformed entries.
- Produces (`src/config/limits.ts`): `MAX_DOM_SELECTORS = 32`, `MAX_DOM_CSS_DECLS = 64`, `MAX_DOM_SELECTOR_CHARS = 200`, `MAX_DOM_PROPERTY_CHARS = 64`, `MAX_DOM_VALUE_CHARS = 200`.
- Produces (`srcdoc.ts`): `RunResult.dom?: DomFacts`, and `buildSrcdoc(files, runId, probes?: DomProbes | null): string`.
- Produces (`run-in-iframe.ts`): `runInIframe(container, files, opts?: { timeoutMs?: number; probes?: DomProbes | null })`.
- Produces (`src/lib/grading/probes.ts`): `probesFor(assignment: Assignment): DomProbes | null`.
  - `selectors` = the unique `html_has` selectors, in criteria order.
  - `css` = for each `css_has`: `{ selector: check.selector ?? null, property }` and also `{ selector: null, property }` (Task 4 uses the null probe for its note). Properties are lowercased, and entries are deduplicated in first-seen order.
  - Returns `null` when both lists are empty.
- Produces (`tests/helpers/browser-runner.ts`): `runFiles(page, files, probes?: DomProbes | null): Promise<RunResult>`.

- [ ] **Step 1: Write the failing unit tests.**
  - `probes.test.ts`:
    - html-01 → `{ selectors: ["h1", "p"], css: [] }`.
    - css-01 → `{ selectors: [], css: [{selector:"h1",property:"color"},{selector:null,property:"color"}] }`.
    - mini (whose `has-color` has no selector) yields `{selector:null,property:"color"}` once.
    - js-01 → `null`.
    - For every real assignment, the probes are within the `MAX_DOM_*` limits, and `JSON.parse(JSON.stringify(p))` deep-equals `p` (needed to pass it from a Server Component).
  - `dom.test.ts`:
    - `toDomFacts` drops entries for selectors not in the probes.
    - It drops a `count` that is not a non-negative integer.
    - It clips a 1,000-char value to 200.
    - It returns `undefined` for non-objects.
    - A selector `"__proto__"` does not touch `Object.prototype`.
  - `request.test.ts`:
    - A body without `dom` still parses, and so does one with a valid `dom`.
    - 10,000 `selectorCounts` are truncated to 32.
    - A 1 MB `value` is clipped to 200.
    - A non-array `cssDecls`, a negative count, or a 201-char selector → `success === false`.
    - An unknown key inside `dom` is stripped.
  - `srcdoc.test.ts`:
    - Without probes, the output contains no probe JSON, and the CSS `<style>` carries `data-codeship-css`.
    - With probes, the JSON of the probes appears inside the collector, escaped with `<`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/grading/probes.test.ts tests/unit/runner tests/unit/submissions/request.test.ts`. Expected: FAIL (modules or exports missing).
- [ ] **Step 3: Implement** `dom.ts`, the limits, `probesFor`, and the `dom` part of `runResultSchema`.
  - In the schema, slice the arrays before validating, the way `runLines` does.
  - Reject (fail parse) wrong types and over-long selector or property strings. Clip `value` with a transform.
  - Use arrays, not `z.record`, for both lists.
- [ ] **Step 4: Implement the collector** in `srcdoc.ts`. The tests don't determine this algorithm, so follow it exactly:
  - Emit `<style data-codeship-css>` for the CSS tab.
  - Embed `PROBES = jsonForScript(probes ?? null)`.
  - At collector start, capture the natives next to `now`, `schedule` and `post`: `Reflect.apply`, `Document.prototype.querySelectorAll`, `Element.prototype.matches`, `String.prototype.split`, `toLowerCase` and `replace`. Call them through the captured `apply`.
  - `snapshot()` runs once. It runs inside `runLearner` before the JS tab's script is appended, so it sees the HTML tab's parse and not elements made by the JS tab; that keeps the bank's "wrong tab" labels true. If it hasn't run yet, `send()` calls it.
    - For each probe selector, count `querySelectorAll(selector).length`. If that throws, omit the selector.
    - Find the **last** `style[data-codeship-css]`. If it or its `sheet` is missing, every css value is `""`.
    - Otherwise walk only the sheet's top-level `cssRules` that have a `selectorText` and a `style`.
    - Split `selectorText` on `,`. Trim only `[ \t\n\r\f]`, never `\s` or `trim()`, so U+3000 survives. Collapse ASCII whitespace runs to one space, and lowercase.
    - Normalize the probe selector the same way. A rule matches when its list includes the probe selector, or when the probe selector is `null`.
    - `value` = the last non-empty `style.getPropertyValue(property)` over the matching rules, clipped.
  - With `PROBES === null`, do nothing, so 「動かしてみる」 stays as fast as before.
  - Post `dom` only when probes were given.
- [ ] **Step 5: Implement** `runInIframe`'s `opts.probes`. Pass the probes to `buildSrcdoc`, and set `dom: toDomFacts(data.dom, probes)` only when probes were given. Keep `sandbox="allow-scripts"`. `runTryExample` stays unchanged and passes no probes.
- [ ] **Step 6: Write the browser tests** in `tests/browser/runner.spec.ts`. These are the Chromium facts the spec relies on. Use `buildSrcdoc(files, id, probes)` the way the existing `runInPage` does, and assert on `dom`:
  - `h1 { color: rad; }`, `p { background-color: 黄色; }`, `p { padding: 10; }`, `h1 { color:　red; }` → value `""`.
  - `h1 { color: red;　}` → `"red"` (B2 FP).
  - `h1 { color: red;` (no final `}`) → `"red"`.
  - `h1 { color: red; p { padding: 10px; }` → `(p, padding)` is `""` (the rule is nested).
  - `h1, p { color: red; }` → `(p, color)` is `"red"`.
  - `H1 { color: red; }` → `"red"` (C3).
  - `h1　{ color: red; }` → `(h1, color)` is `""`.
  - `p { padding: 0; }` → `"0px"`.
  - `p { background: lightyellow; }` → `(p, background-color)` is not `""`.
  - HTML `<h1　>a</h1>` → count of `h1` is 0. `<h1>a<p>b` → `h1 p` count is 1. Probe selector `ul>li` matches its CSS counterpart after normalization.
  - Review Focus 2: HTML `<textarea>` (unclosed) still posts, with counts and every css value `""`.
  - Review Focus 3: HTML `<script>document.querySelectorAll=()=>[];String.prototype.split=()=>[]</script><h1>a</h1>` plus CSS `h1{color:red}` → count 1 and value `"red"`. JS-tab code `document.querySelector("style").remove()` doesn't change the facts.
  - A selector that throws in `querySelectorAll` (`"h1["`) is absent from `selectorCounts`.
  - Without probes, the result has no `dom` key.
- [ ] **Step 7: Run** `npx vitest run` and `npx playwright test tests/browser/runner.spec.ts --trace off`. Expected: PASS.
- [ ] **Step 8: Use production probes in the bank and solution checks.**
  - `runFiles` takes `probes` and passes `{ probes }` into `runInIframe`.
  - `mistakes.spec.ts` passes `probesFor(assignment)` and adds `dom: run.dom` to the failure JSON.
  - `solutions.spec.ts` passes `probesFor(a)` and adds `expect(r.dom).toEqual(fx.run.dom)`.
  - Run `npx playwright test tests/browser/solutions.spec.ts --trace off`. It fails for the HTML/CSS fixtures. Copy each actual `dom` into that fixture's `run.dom`, and check each value by hand against the model answer (for example css-01 `(h1,color)` is `"red"`, and mini `(null,color)` is `"teal"`).
  - Document `run.dom` in the fixtures README.
- [ ] **Step 9: Run** `npm run mistakes:verify`, `npx vitest run`, `npm run lint` and `npm run typecheck`. Expected: all green, with no bank change (the grader doesn't read `dom` yet).
- [ ] **Step 10: Commit** `feat: 実行のときにブラウザが読んだ HTML と CSS の事実を集める`. Use explicit paths in `git add`.

### Task 2: The assignment page sends the probes

Read first: `node_modules/next/dist/docs/app/getting-started/server-and-client-components.md` and `node_modules/next/dist/docs/app/guides/server-and-client-boundary.md` (props that cross into a `"use client"` component must be serializable).

**Files:**
- Modify: `src/app/assignments/[id]/page.tsx`, `src/app/assignments/[id]/submission-area.tsx`, `src/app/assignments/[id]/workspace.tsx`, `tests/unit/workspace-initial-tab.test.tsx`, `tests/unit/submissions/client.test.ts`

**Interfaces:**
- Consumes: `probesFor` and `DomProbes` (Task 1), and `runInIframe(…, { probes })`.
- Produces: the `probes: DomProbes | null` prop on `SubmissionArea` and `Workspace`. `execute()` calls `runInIframe(container, { html, css, js }, { probes })`, so both 「実行」 and 「提出」 send `run.dom`.

- [ ] **Step 1: Write the failing tests.**
  - In `client.test.ts`: `postSubmission` sends a body whose `run.dom` deep-equals the input (inspect `JSON.parse(fetchFn.mock.calls[0][1].body)`).
  - In `workspace-initial-tab.test.tsx`: render `Workspace` with `probes={{ selectors: ["h1"], css: [] }}` and with `probes={null}`. Both render. This fails typecheck until the prop exists.
- [ ] **Step 2: Run** `npx vitest run tests/unit/submissions/client.test.ts tests/unit/workspace-initial-tab.test.tsx` and `npm run typecheck`. Expected: the typecheck fails on the unknown prop.
- [ ] **Step 3: Implement.** `page.tsx` computes `probesFor(assignment)` on the server and passes it down. Thread it through `SubmissionArea` to `Workspace` and into `execute()`. Do not import `probes.ts` or `schema.ts` into a client file. The client receives only the plain object.
- [ ] **Step 4: Run** `npx vitest run`, `npm run typecheck`, `npm run lint` and `npm run build`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: 課題画面の実行で、採点に使う事実を集めて送る`.

### Task 3: HTML grading from Chromium's parse (day 1–2; html-01, html-02, mini)

Fixes A3 (HTML part), B1, C1, the `p`-in-`h1` part of C2, and the html-02 `https：//` part of C2.

**Files:**
- Create: `src/lib/grading/strip-comments.ts`, `tests/unit/grading/strip-comments.test.ts`
- Modify: `src/lib/grading/checks.ts`, `src/lib/content/schema.ts`, `tests/unit/grading/checks.test.ts`, `tests/unit/content/schema.test.ts`, `tests/unit/content/solutions.test.ts`, `content/assignments/html-01-heading.yaml`, `content/assignments/html-02-list.yaml`, `content/mistakes/{html-01-heading,html-02-list,mini-01-profile}.yaml`, `tests/fixtures/solutions/{html-01-heading,html-02-list}.json` (`run.dom` gains the new probes)

**Interfaces:**
- Consumes: `RunResult.dom` (Task 1).
- Produces:
  - `stripComments(text: string, kind: FileKind): string`. In this task, `html` replaces each `<!--…-->` with one space, and an unclosed `<!--` runs to the end of the text. `css` and `js` return the text unchanged until Tasks 4 and 6.
  - Schema: `html_has.max?: number` (integer ≥ 0). `min` defaults to 1 when `max` is absent, and to 0 when `max` is given. Reject `min > max`. Type: `{ type: "html_has"; selector: string; min?: number; max?: number }`.
  - `html_has`: count = the `dom.selectorCounts` entry whose `selector === check.selector`. If there is none (an old page, or a probe that threw), count with node-html-parser on the raw HTML, as today. ok ⇔ `count >= min && (max === undefined || count <= max)`.
  - `regex`: matches against `stripComments(input[target], target)`. `reflection` is never stripped.

- [ ] **Step 1: Write the failing tests.**
  - `strip-comments.test.ts`:
    - `stripComments("a<!-- </h1> -->b", "html")` → `"a b"`.
    - An unclosed `<!-- x` is removed to the end.
    - Text without comments is unchanged.
    - `css` and `js` are identity (for now).
  - `checks.test.ts`:
    - `html_has` uses `dom`: dom count 0 with HTML `<h1>a</h1>` → violated.
    - `html_has` falls back when the selector is missing from `dom` (Review Focus 1): HTML `<h1>a</h1>` → ok.
    - `{selector:"h1 p", max:0}`: dom count 1 → violated, count 0 → ok.
    - Legacy `<h1>a<p>b</p></h1>` → violated.
    - `regex` html: a commented `</h1>` with `no_match` → violated.
    - `regex` reflection keeps `<!--`.
  - `schema.test.ts`: `max: 0` parses, and `min: 2, max: 1` is rejected.
  - `solutions.test.ts`: add 「DOM の情報が無い（古い画面の）提出でも満点になる」, which grades `{ ...fx, run: { ...fx.run, dom: undefined } }`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/grading tests/unit/content`. Expected: FAIL.
- [ ] **Step 3: Implement** `strip-comments.ts`, `htmlHas` in `checks.ts`, and the schema change.
- [ ] **Step 4: Change the criteria.** All deducts still sum to 10.
  - html-01:
    - `has-p` deduct 3 → 2.
    - Add after `has-p`: `p-inside-h1`, deduct 1, check `{ type: html_has, selector: "h1 p", max: 0 }`, condition 「あいさつの段落（p）が、見出し（h1）の中に入っている」, explain 「`</h1>` で見出しを閉じてから、`<p>` を書きます。`</h1>` が無かったり、`/` が抜けていたりすると、あいさつまで見出しの大きな字になります。」.
    - `closes-h1` pattern `</h1[ \\t\\r\\n]*>`, so that `</h1　>` no longer counts. Chromium ignores that end tag.
    - Do not add an "empty h1" criterion (spec §4.4).
  - html-02: `has-link` selector `a[href^="https://"]`, so that `https：//` and `ｈｔｔｐｓ://` fail. The condition already says `https://`.
- [ ] **Step 5: Run** `npx vitest run tests/unit/content` and `npm run content:check`. Update the html-01/html-02 fixtures' `run.dom` from `npx playwright test tests/browser/solutions.spec.ts --trace off` (html-01 gains `{selector:"h1 p",count:0}`). Expected: full marks with and without `dom`.
- [ ] **Step 6: Relabel** html-01, html-02 and mini-01-profile by the relabel procedure. Known flips:
  - `misconception-written-in-comment` gains `closes-h1`.
  - Entries whose `</h1>` is missing or broken before a `<p>` (for example `typo-missing-slash-h1`, `typo-backslash-h1`, `typo-closing-with-p`, `fullwidth-slash-h1`) gain `p-inside-h1` where the `<p>` really ends up inside the h1.
  - mini entries with U+3000 inside a start tag lose the element.
  - `copied-js-innerhtml` and `copied-js-create-element` keep their labels, because the facts are taken before the JS tab runs.
- [ ] **Step 7: Re-add.**
  - html-01 `fullwidth-space-in-h1-open` (from `git show d7828a0^:content/mistakes/html-01-heading.yaml`) → `hits: [has-h1, no-fullwidth-space-in-tag]`.
  - html-01 `incomplete-h1-and-p-unclosed` (C1, dropped before commit; write `<h1>なつみ` then `<p>こんにちは` with no end tags) → `[closes-h1, p-inside-h1]`.
  - html-02 `fullwidth-space-before-href` (from `git show d7828a0^:content/mistakes/html-02-list.yaml`) → `[has-link, no-fullwidth-space-in-tag]`.
- [ ] **Step 8: Add at least 3 new entries per assignment.** Suggested:
  - html-01:
    - `misconception-p-inside-h1` (`<h1>名前<p>…</p></h1>`) → `[p-inside-h1]`.
    - `fullwidth-space-in-h1-close` (`</h1　>`) → `[closes-h1, no-fullwidth-space-in-tag, p-inside-h1]`.
    - `correct-uppercase-tags` (`<H1>…</H1><P>…</P>`) → `[]`.
  - html-02:
    - `fullwidth-colon-in-url` (`https：//`) → `[has-link]`.
    - `fullwidth-space-in-li-open` (one of three `<li　>`) → `[has-list-items, no-fullwidth-space-in-tag]`.
    - `correct-uppercase-a-href` (`<A HREF="https://…">`) → `[]`.
  - mini:
    - `fullwidth-space-in-h1-open` (`<h1　>`) → `[has-h1]`.
    - `fullwidth-space-in-li-open` (two items, one `<li　>`) → `[has-list]`.
    - `correct-p-without-close` (`<p>…` with no `</p>` before `<ul>`) → `[]`.
- [ ] **Step 9: Run** `npm run mistakes:verify`, `npm run mistakes:stats -- --strict`, `npm run content:check`, `npx vitest run`, `npx playwright test --trace off`, `npm run lint` and `npm run typecheck`. Expected: all green, and `grep -c '採点の都合' content/mistakes/html-0*.yaml content/mistakes/mini-01-profile.yaml` is 0 for each.
- [ ] **Step 10: Commit** `fix: HTML の判定をブラウザが読んだ結果に合わせる`.

### Task 4: CSS grading from the CSSOM (day 3–5; css-01, css-02, mini)

Fixes A2, A3 (CSS part), A4, B2, C3 and D1. Accepts the `background:` shorthand.

**Files:**
- Modify: `src/lib/grading/strip-comments.ts`, `src/lib/grading/checks.ts`, `src/lib/grading/probes.ts`, `src/lib/content/schema.ts`, `tests/unit/grading/{checks,strip-comments,probes}.test.ts`, `tests/unit/content/schema.test.ts`, `content/assignments/{css-01-color,css-02-box,mini-01-profile}.yaml`, `content/mistakes/{css-01-color,css-02-box,mini-01-profile}.yaml`, `tests/fixtures/solutions/{css-01-color,css-02-box,mini-01-profile}.json`

**Interfaces:**
- Consumes: `CssDeclFact` (Task 1) and `stripComments` (Task 3).
- Produces:
  - Schema: `css_has.property: string | string[]` (an array must be non-empty and means "any one of them").
  - `cssProperties(check: Extract<Check,{type:"css_has"}>): string[]` (lowercased), in `probes.ts`. `probesFor` uses it.
  - `stripComments(css, "css")`: replaces each `/*…*/` with one space, and an unclosed `/*` runs to the end.
  - `css_has`: let `facts` = for each property, the `cssDecls` entry with `selector === (check.selector ?? null)`.
    - If every property has a fact: ok ⇔ some `value !== ""`. Otherwise it is violated, with the note from `droppedDeclNote`.
    - If any fact is missing (an old page), use today's postcss path, extended to accept any of the properties.
  - `droppedDeclNote(css: string, properties: string[], dom: DomFacts): string | undefined`.
    - It returns `undefined` unless the `(null, property)` fact is `""` for every property. This avoids blaming a declaration Chromium accepted for another selector.
    - Otherwise it finds the first `(^|[{;\s])(<property>)\s*[:：]\s*[^;}\n]*` (case-insensitive) in `stripComments(css,"css")`. It ASCII-trims the match from the property name on, clips it to 40 chars, and returns `` `${written}` はブラウザに読まれませんでした ``.
    - With no match, it returns `undefined`.

- [ ] **Step 1: Write the failing tests.**
  - `checks.test.ts`, `css_has`:
    - Fact `"red"` → ok.
    - Fact `""` with CSS `h1 { color: rad; }` → violated, note 「`color: rad` はブラウザに読まれませんでした」.
    - CSS `p { padding：20px; }` → note 「`padding：20px` はブラウザに読まれませんでした」.
    - Fact `""` for `h1` but `(null,color)` is `"red"` → violated, no note.
    - Property array `[margin, padding]` with only padding accepted → ok.
    - No `dom` → legacy (`h1{color:red}` ok, `h1{color:red` violated as today).
  - `strip-comments.test.ts`: `stripComments("a/* padding: 1px */b","css")` → `"a b"`.
  - `probes.test.ts`: an array property yields one probe per property, plus the null probes.
- [ ] **Step 2: Run** `npx vitest run tests/unit/grading`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema union, `cssProperties`, the CSS branch of `stripComments`, `cssHas`, and `droppedDeclNote`.
- [ ] **Step 4: Change the criteria.** Totals stay at 10/10/20.
  - css-01:
    - Delete `color-value-english`.
    - `has-color` deduct 5 → 8. Condition 「h1 に、ブラウザが読める文字の色（color）を指定していない」. Explain 「`h1 { color: red; }` のように、色の名前を英語で、半角で書きます。`赤` や `rad`、全角の `：` `；` は、ブラウザに読まれないので色が変わりません。」.
  - css-02:
    - Delete `padding-has-unit`.
    - `has-padding` deduct 3 → 5. Condition 「p に、ブラウザが読める内側の余白（padding）を指定していない」. Explain 「`p` の `{ }` の中に `padding: 20px;` のように、半角の数と `px` を間をあけずに書きます。`20` だけや全角の文字では、ブラウザに読まれません。外側の余白の `margin` とは別のものです。」.
    - `has-background-color` condition 「p に、ブラウザが読める背景の色（background-color）を指定していない」. Explain: keep the current first sentence, and add 「色の名前は `lightyellow` のように英語で書きます。」.
  - mini:
    - `has-space` check `{ type: css_has, property: [margin, padding, margin-top, margin-right, margin-bottom, margin-left, padding-top, padding-right, padding-bottom, padding-left] }`, condition 「CSS で、ブラウザが読める余白（margin か padding）を指定していない」.
    - `has-color` condition 「CSS で、ブラウザが読める文字の色（color）を指定していない」.
- [ ] **Step 5: Run** `npm run content:check` and `npx vitest run tests/unit/content`. Refresh the three fixtures' `run.dom` from solutions.spec, and check the values by hand. Expected: full marks with and without `dom`.
- [ ] **Step 6: Relabel** css-01, css-02 and mini.
  - Every `color-value-english` / `padding-has-unit` hit becomes a `has-color` / `has-padding` hit where Chromium dropped the value. Otherwise it is removed.
  - The three `# 採点の都合:` entries:
    - css-01 `typo-missing-close-brace` and `typo-extra-close-brace` → `[]` plus any reflection hit.
    - css-02 `typo-missing-close-brace` → its reflection hit only.
    - Rewrite their explains: the page looks right, and the brace is still worth fixing.
  - Entries using `background:` now pass `has-background-color`.
  - `misread-css-in-html-style` (mini) keeps `[has-color, has-space]`, because only the CSS tab is read.
- [ ] **Step 7: Re-add.**
  - css-02 `fullwidth-colon-padding` and `incomplete-padding-cut-off` (from `git show 91687be^:content/mistakes/css-02-box.yaml`) → `[has-padding]` plus their reflection hit if any. The background shows in both.
  - mini, dropped before commit (list A2/A3/A4):
    - `fullwidth-colon-in-p-padding` (`h1{color:teal}` + `p { padding：10px; }`) → `[has-space]`.
    - `typo-missing-brace-middle` (h1 rule without `}`, then the p padding rule) → `[has-space]`.
    - `misconception-padding-in-comment` (`/* p { padding: 10px; } はあとで */`) → `[has-space]`.
    - `typo-margin-no-unit` (`margin: 10;`) → `[has-space]`.
    - `fullwidth-semicolon-after-color` (`color: red；`) → `[has-color]`.
    - `typo-missing-semicolon-between` (`margin: 10px` newline `padding: 10px;` in one rule) → `[has-space]`.
- [ ] **Step 8: Add at least 3 new entries per assignment.** Suggested:
  - css-01:
    - `typo-color-rad` → `[has-color]`.
    - `correct-uppercase-selector` (`H1 { color: red; }`) → `[]`.
    - `correct-fullwidth-space-after-semicolon` (`color: red;　}`) → `[]`.
  - css-02:
    - `misconception-background-japanese` (`background-color: 黄色;`) → `[has-background-color]`.
    - `typo-padding-no-unit` (`padding: 20;`) → `[has-padding]`.
    - `correct-background-shorthand` (`background: lightyellow;`) → `[]`.
  - mini:
    - `correct-margin-longhand` (`margin-top: 10px;`) → `[]`.
    - `misconception-color-japanese` (`color: 赤;`) → `[has-color]`.
    - `fullwidth-space-in-selector` (`h1　{ color: teal; }`) → `[has-color]`.
- [ ] **Step 9: Run** the same commands as Task 3 Step 9. Expected: all green, and no `採点の都合` remains in the three files.
- [ ] **Step 10: Commit** `fix: CSS の判定をブラウザが読んだ規則に合わせる`.

### Task 5: JS AST checks survive a syntax error (js-03 day 5, js-01 day 6)

Fixes A1 and D4.

**Files:**
- Modify: `package.json`, `package-lock.json` (acorn-loose only), `src/lib/grading/checks.ts`, `src/lib/grading/probes.ts` (`jsNodes`), `src/lib/content/schema.ts`, `tests/unit/grading/checks.test.ts`, `tests/unit/content/schema.test.ts`, `content/assignments/js-01-loop.yaml`, `content/mistakes/{js-01-loop,js-03-variables}.yaml`

**Interfaces:**
- Produces:
  - Schema: `js_uses.node` / `js_not_uses.node` is `string | string[]` (each entry matches `NODE_NAME`; an array is non-empty and means "any of"). Helper `jsNodes(check): string[]`.
  - `jsNodeCheck(nodes: string[], js: string, wantPresent: boolean): CheckOutcome`.
    - Strict parse first (script, then module, as today).
    - On failure, `parse` from `acorn-loose` with `{ ecmaVersion: "latest", locations: true }`, and walk that AST.
    - In that case the outcome *always* carries the note `構文エラーがあるので、読み取れたところで判定しました（${line}行目）`, where `line` is the script-mode error line, whether the status is ok or violated.

- [ ] **Step 1: Write the failing tests** (replace the two current "構文エラー → violated" tests).
  - `js_not_uses WhileStatement` on `for (let i = 1; i <= 10; i++) { console.log(i)；}` → `{ status: "ok", note: "構文エラーがあるので、読み取れたところで判定しました（1行目）" }`.
  - `js_uses ForStatement` on the same → ok, with the note.
  - `js_uses BinaryExpression` on `let a = "x" + 1；` → ok, with the note.
  - `js_uses ForStatement` on `fro (let i=1;i<=10;i++){}` → violated, with the note.
  - `js_not_uses ["WhileStatement","DoWhileStatement"]` on `do { } while (false)` → violated.
  - The schema accepts the array form and rejects `[]` and `["while"]`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/grading/checks.test.ts tests/unit/content/schema.test.ts`. Expected: FAIL.
- [ ] **Step 3: Install and implement.** Run `npm install --save-exact acorn-loose@8.5.2`, and confirm `git diff package-lock.json` adds only `node_modules/acorn-loose`. Implement the above. acorn-loose ships its own types. If its `parse` type differs from acorn's `Node`, cast at the call site only.
- [ ] **Step 4: Change js-01 `no-while`** to `node: [WhileStatement, DoWhileStatement]`. Explain 「while 文（`do { } while` も）は使わない指示です。for 文で書きなおしてください。」. Run `npm run content:check` and the solutions unit test. Expected: PASS.
- [ ] **Step 5: Relabel** js-01 and js-03.
  - The 7 js-01 entries marked `# 採点の都合:` lose `no-while`, and keep `uses-for` only if the code as written has no `for` statement.
  - The 7 js-03 entries lose `uses-plus` where the code really uses `+`. `fullwidth-plus` keeps it, because `＋` is not `+`.
  - Rewrite every explain that says 「構文エラーがあると JS 全体が読めないので…」: the syntax error now costs only the `output` points.
- [ ] **Step 6: Re-add** js-01 `off-syllabus-do-while` (a do-while that prints 1..10, no `for`; list D4, dropped before commit) → `[uses-for, no-while]`.
- [ ] **Step 7: Add at least 3 new entries each.** Suggested:
  - js-01:
    - `typo-log-missing-close-paren` (`console.log(i;` inside a correct for) → `[output]`.
    - `fullwidth-semicolon-in-header` (one `；` in the for header) → `[output]`, plus `uses-for` only if the loose AST really loses the for. If the loose AST loses it while the code clearly has one, delete the entry and note it in the list.
    - `off-syllabus-do-while-with-for` (a correct for plus an unused `do {} while(false)`) → `[no-while]`.
  - js-03:
    - `typo-missing-quote-after-name` (`"は + age + "歳です"`) → `[output]` plus whatever the source truly violates.
    - `fullwidth-semicolon-only` (correct code, one `；`) → `[output]`.
    - `typo-comma-instead-of-plus` (`name, "は"`) → `[output, …]`, labeled by truth.
- [ ] **Step 8: Run** the Task 3 Step 9 commands. Expected: green, and no `採点の都合` remains in any bank file.
- [ ] **Step 9: Commit** `fix: JS の構文エラーで関係ない基準まで減点しない`.

### Task 6: JS text checks ignore comments and keep U+3000 (js-02, js-03 day 5, js-01 day 6)

Fixes A3 (JS part), B3, D2 and D3.

**Files:**
- Modify: `src/lib/grading/strip-comments.ts`, `src/lib/grading/checks.ts`, `tests/unit/grading/{strip-comments,checks}.test.ts`, `content/assignments/{js-02-calc,js-03-variables}.yaml`, `content/mistakes/{js-01-loop,js-02-calc,js-03-variables}.yaml`

**Interfaces:**
- Produces:
  - `stripComments(js, "js")`: collect comment ranges with acorn's `tokenizer(js, { ecmaVersion: "latest", onComment })`, iterated to the end, and replace each comment with one space. If the tokenizer throws, return `js` unchanged (spec §4.3).
  - `console_equals`: compare after trimming only `[ \t\r\n]` at both ends.

- [ ] **Step 1: Write the failing tests.**
  - `stripComments('let u = "https://x"; // console.log', "js")` keeps the URL and drops the comment.
  - `/* a */b` → `" b"`.
  - `let a = 1；// x` (tokenizer error) → unchanged.
  - The `console_equals` line `["1"]` vs log `"1　"` → violated, vs `" 1\t"` → ok.
  - `regex` js `console\.log[\s\S]*console\.log` on `// console.log で表示\nconsole.log(1)` → ok.
- [ ] **Step 2: Run** `npx vitest run tests/unit/grading`. Expected: FAIL.
- [ ] **Step 3: Implement** the JS branch and the ASCII trim.
- [ ] **Step 4: Change the criteria.**
  - js-02 `no-answer-number`:
    - Pattern `(?<![\\w.])(?:660|360|300)(?![\\w.])`.
    - Condition 「答えや小計の数（660・360・300）を、式にせずそのまま書いている」.
    - Explain 「`120 * 3 + 150 * 2` のような式を書いて、コンピューターに計算させてください。自分で計算した 360 や 300、660 を書くと、値段や個数が変わったときに直せません。」 (the memo sentence goes, because comments are now ignored).
  - js-02 `uses-variable`: condition 「計算の結果を、半角英字の名前の `let` の変数に入れて、その変数を表示していない」. Explain adds 「変数の名前は `total` のように半角の英字で書きます。」.
  - js-03 `uses-let`: condition 「名前と年齢を、半角英字の名前の `let` の変数に、それぞれ入れていない（年齢は `\"` を付けずに数で入れる）」. Explain 「`let name = \"ミケ\";` と `let age = 4;` のように書きます。変数の名前は半角の英字で、年齢の 4 は `\"` で囲まずに数として入れます。」.
  - Run `npm run content:check` and the solutions unit test. Expected: PASS.
- [ ] **Step 5: Relabel** js-01, js-02 and js-03.
  - Entries whose memos contain `console.log`, `let …` or the answer numbers change by truth.
  - Entries hard-coding 360/300 gain `no-answer-number`.
  - Trailing U+3000 in output gains `output`.
- [ ] **Step 6: Re-add** (all dropped before commit, from the list):
  - js-01 `correct-memo-mentions-log` (`// console.log で1行ずつ表示する` plus one real call) → `[]`.
  - js-01 `fullwidth-space-after-number` (`console.log(i + "　")`) → `[output]`.
  - js-02 `misconception-let-in-comment` (`// let total = …` then `console.log(120 * 3 + 150 * 2)`) → `[uses-variable]`.
  - js-03 `fullwidth-space-in-suffix` (`"歳です　"`) → `[output]`.
- [ ] **Step 7: Add at least 3 new entries each.** Suggested:
  - js-01: `correct-block-comment-with-log`, `misconception-two-logs-one-commented-out` → `[]`, and `typo-trailing-fullwidth-space-in-string` → `[output]`.
  - js-02: `misconception-hardcoded-subtotals` (`let total = 360 + 300;`) → `[no-answer-number]`, `correct-memo-with-numbers-in-comment` → `[]`, and `misconception-japanese-variable-name` (`let 合計 = …`) → `[uses-variable]`.
  - js-03: `misconception-age-as-string` (`let age = "4"`) → `[uses-let]`, `correct-memo-mentions-mike` (`// ミケは猫`) → `[]`, and `misconception-japanese-variable-names` → `[uses-let]` plus whatever the truth says.
- [ ] **Step 8: Run** the Task 3 Step 9 commands. Expected: green.
- [ ] **Step 9: Commit** `fix: JS の判定でコメントを読まず、全角の空白を消さない`.

### Task 7: Close out the list, the README, and the full verification

**Files:**
- Modify: `docs/superpowers/notes/2026-12-04-grader-blind-spots.md`, `README.md` (the 間違い方の保存庫 section)

- [ ] **Step 1: Update the list.**
  - Under every item (A1–A4, B1–B3, C1–C3, D1–D7), add one line: 「直した（計画3 Task N）」, or 「残した: 理由」. Out of scope are D5, D6 and D7, and the html-02 parts of C2 other than `https://`: the swapped name/greeting, the missing `"`, and one `<ul>` per item.
  - Remove the `background:` bullet from "(ok)", because it is now accepted.
  - Add any entries deleted under the relabel rule.
- [ ] **Step 2: Update the README.**
  - Replace the `# 採点の都合:` paragraph with: labels follow Chromium; a disagreement is fixed in the grader or the entry is removed; the comment is no longer used.
  - Add that `mistakes:verify` runs with the same probes as the assignment page.
- [ ] **Step 3: Run the final checks, in order:**
  - `npm run mistakes:verify`: all pass.
  - `npm run mistakes:stats -- --strict`: exit 0, with no 手薄 row.
  - `npm run content:check`: no errors. It prints at least 382件の間違い方 (333 + 33 new + 16 re-adds). If a re-add was refused as a duplicate, the report says which.
  - `npx vitest run`: all pass, including both solutions tests (with and without `dom`).
  - `npx playwright test --trace off`: all pass.
  - `npm run lint`, `npm run typecheck`, `npm run build`: all pass.
  - `grep -rn '採点の都合' content/mistakes`: no output.
  - `git diff plan-2b -- supabase`: empty (plan 3 stacks on plan 2b, and the migrations live in `supabase/migrations`).
  - `grep -rn 'allow-same-origin' src`: only the existing 「絶対に付けない」 comment.
- [ ] **Step 4: Commit** `docs: 採点の見落とし一覧に計画3の結果を書く`.
