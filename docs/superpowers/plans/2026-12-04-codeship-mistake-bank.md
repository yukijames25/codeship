# 間違い方の保存庫（計画2b） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every week-1 assignment and js-01-loop gets a bank of at least 30 labeled wrong (and correct) submissions. A command checks that the real program grader agrees with each label, and another command prints counts per assignment.

**Architecture:**
- The bank lives in `content/mistakes/<assignment id>.yaml`.
- A loader with a zod schema (`src/lib/content/mistake.ts`) validates each file. It checks that the assignment exists, that every labeled criterion exists, that ids are unique, and that no submission is a duplicate after whitespace is normalized. `content:check` runs it.
- Verification is a Playwright spec. It runs every submission through the real `runInIframe` in Chromium, grades it with `gradeSubmission`, and compares the program-checked criteria that failed with the labels.
- A pure `compareLabels` function holds the comparison logic so it can be unit-tested.
- A tsx script prints the stats table.

**Tech Stack:** TypeScript, zod 4, `yaml`, Vitest, Playwright (Chromium preinstalled), esbuild (already used by `tests/browser/solutions.spec.ts`), tsx.

**Spec:**
- `docs/superpowers/specs/2026-12-04-week1-lessons-design.md` §5.5 and §8-1
- Parent: `docs/superpowers/specs/2026-12-03-codeship-design.md` §7.5

## Global Constraints

- No DB or SQL changes, and no runtime AI calls. This plan covers only the bank's data and its verification. Searching the bank with Groq and the AI-grading eval belong to R2.
- Running cost stays ¥0, and no new npm dependencies are added.
- Each entry has `id`, `type`, a submission (`html`/`css`/`js`/`reflection`), `hits` (the list of criterion ids it violates, which is its correct label), and `explain` (the text shown to the learner).
- `type` is one of: `typo` (書き間違い), `fullwidth` (全角の混入), `misconception` (文法の誤解), `misread` (課題文の読み違い), `off-syllabus` (指定外の文法), `off-by-one` (範囲が1つずれる), `incomplete` (途中まで), `reflection-mismatch` (考察とコードが合っていない), `copied` (ネットのコードを写したような書き方), `correct` (正解、比較用).
- Each assignment has at least 30 entries, with at least 6 distinct types and at least 2 `correct` entries. Variety matters more than volume: submissions that are identical after whitespace normalization are an error.
- If an entry's program-check result doesn't match its label, fix or delete the entry. Do not change the label to match the grader unless the grader is right. Never change an assignment's criteria to fit a bank entry, and do not touch `content/assignments/*` at all in this plan.
- Labels for `ai` criteria (the reflection) are set by the author and confirmed by the task reviewer. Verification compares non-`ai` criteria only.
- Copy rules for `explain`: やさしい日本語の です・ます体, 1〜3 short sentences, no answer code longer than one line. Say what went wrong and where to look. Use the same terms as the lessons: 実行結果 = the page, 出力 = the console, and the tabs are named HTML / CSS / JS タブ.
- Never put a real email anywhere. Use `<Yukiのメール>`.

## Review Focus

1. A criterion id renamed in an assignment YAML leaves a bank entry pointing at a criterion that no longer exists. `content:check` must fail and name the file and the entry. This is pinned in Task 1.
2. A submission that never ends (`while (true)`) must not hang the verification run. The runner's timeout or loop guard must turn it into a normal graded result. This is pinned in Task 2 (per-test timeout) and Task 6 (a real infinite-loop entry).
3. Full-width characters inside YAML block scalars (a U+3000 space, `；`, `（`) must reach the grader byte-for-byte. A parser that trims or folds them would make the full-width labels meaningless. This is pinned in Task 1.
4. Two entries that differ only in whitespace or indentation count as the same mistake and must be rejected. This is pinned in Task 1.
5. A `reflection-mismatch` entry whose code is correct passes verification only when no program check fires, and its `hits` lists only the `ai` criterion. This is pinned in Task 1 (`compareLabels`) and exercised in Tasks 3–6.

---

### Task 1: Bank schema, loader and content:check

**Files:**
- Create: `src/lib/content/mistake.ts`
- Create: `tests/unit/content/mistake.test.ts`
- Create: `tests/unit/content/fixtures/mistakes/` (small YAML fixtures for the tests)
- Modify: `scripts/check-content.ts` (load the bank and print 「N件の間違い方を確認しました」; errors exit 1)

**Interfaces:**
- Produces:
  - `type MistakeType = "typo" | "fullwidth" | "misconception" | "misread" | "off-syllabus" | "off-by-one" | "incomplete" | "reflection-mismatch" | "copied" | "correct"`
  - `interface MistakeEntry { id: string; type: MistakeType; html: string; css: string; js: string; reflection: string; hits: string[]; explain: string }`
  - `interface MistakeBank { assignmentId: string; entries: MistakeEntry[] }`
  - `class MistakeFileError extends Error` with `filePath`
  - `loadAllMistakeBanks(dir?: string): MistakeBank[]`: the default dir is `content/mistakes`. A missing dir returns `[]`.
  - `checkMistakeRefs(banks: MistakeBank[], assignments: Assignment[]): string[]`: returns error messages.
  - `compareLabels(assignment: Assignment, entry: MistakeEntry, result: GradeResult): { ok: boolean; missing: string[]; unexpected: string[] }`
    - It compares the non-`ai` criteria that the result marks `violated` against `entry.hits` without `ai` criteria.
    - `missing` = labeled but not violated. `unexpected` = violated but not labeled.
- File format: `assignment: <id>` plus `entries: [...]`. The submission fields `html`, `css`, `js` and `reflection` are optional in YAML and default to `""`. `hits` defaults to `[]`.

- [ ] **Step 1: Write failing tests** in `tests/unit/content/mistake.test.ts`:
  - A valid fixture loads and keeps a U+3000 space and `；` inside a `|` block scalar exactly (`expect(entry.js).toContain("　")`).
  - An unknown `type` → `MistakeFileError` naming the file.
  - An entry id duplicated within a file → error.
  - Two entries whose `html+css+js+reflection` are equal after `s.replace(/\s+/g, "")` → error naming both ids.
  - `checkMistakeRefs` returns an error naming the file, entry id and criterion id when `hits` has an unknown criterion. It also errors when `assignment` doesn't match any assignment, and when the file name ≠ `assignment`.
  - `type: correct` with non-empty `hits` → error. A non-`correct` entry with empty `hits` → error.
  - `compareLabels`:
    - It reports `ok` when the violated set equals the non-`ai` hits.
    - It ignores `ai` criteria in both directions. A `reflection-mismatch` entry with `hits: [<ai id>]` and no violations → `ok`.
    - It lists `missing` and `unexpected` correctly.
- [ ] **Step 2:** Run `npx vitest run tests/unit/content/mistake.test.ts`. Expected: FAIL because the module is missing.
- [ ] **Step 3:** Implement `src/lib/content/mistake.ts`, using zod `.strict()` like `lesson.ts`. Wire `loadAllMistakeBanks` and `checkMistakeRefs` into `scripts/check-content.ts`, after the lesson checks, in the same error style.
- [ ] **Step 4:** Run `npx vitest run` and `npm run content:check`. Expected: all pass. content:check prints 「0件の間違い方を確認しました」 while the folder is empty.
- [ ] **Step 5:** Commit `feat: 間違い方の保存庫の形式と確認を追加`.

### Task 2: Verification spec, stats script and docs

**Files:**
- Create: `tests/helpers/browser-runner.ts`. Move the route, esbuild-bundle and `runInIframe` setup out of `tests/browser/solutions.spec.ts` into `async function setupRunnerPage(page: Page): Promise<void>` and `async function runFiles(page: Page, files: {html: string; css: string; js: string}): Promise<RunResult>`.
- Modify: `tests/browser/solutions.spec.ts` to use the helper, with behavior unchanged.
- Create: `tests/browser/mistakes.spec.ts`
- Create: `scripts/mistake-stats.ts`
- Modify: `package.json` scripts: `"mistakes:verify": "playwright test tests/browser/mistakes.spec.ts --trace off"` and `"mistakes:stats": "tsx scripts/mistake-stats.ts"`
- Modify: `README.md`, adding one short section 「間違い方の保存庫」: where the files live, the two commands, and that CI runs the verification as part of `test:browser`.
- Create: `content/mistakes/.gitkeep`

**Interfaces:**
- Consumes: everything Task 1 produces, plus `gradeSubmission` from `src/lib/grading/grade.ts`.
- Produces:
  - `npm run mistakes:verify` and `npm run mistakes:stats`.
  - `mistakes.spec.ts` generates one test per entry, named `<assignment>/<entry id> (<type>)`.

- [ ] **Step 1:** Write `tests/browser/mistakes.spec.ts`:
  - The bundle is built once per worker (in `beforeAll` or a fixture).
  - For each bank and entry, it calls `runFiles` and then `gradeSubmission(assignment, {...entry, run})`. It then runs `expect(compareLabels(...).ok, JSON.stringify({missing, unexpected, logs: run.logs, errors: run.errors})).toBe(true)`.
  - Set the per-test timeout to 20s so an infinite loop fails or finishes quickly and never hangs the suite.
- [ ] **Step 2:** Add a temporary `content/mistakes/html-01-heading.yaml` with one wrong entry and one deliberately mislabeled entry. Run `npm run mistakes:verify`. Expected: the mislabeled entry FAILS with its missing or unexpected ids printed. Delete the temporary file before committing.
- [ ] **Step 3:** Write `scripts/mistake-stats.ts`.
  - It prints one row per assignment, with every assignment listed even when it has no bank: `課題 | 件数 | 型の数 | correct | 基準ごとの件数`.
  - It marks a row `手薄` when the count is under 30, there are fewer than 6 types, or there are fewer than 2 `correct` entries.
  - It exits 0 unless `--strict` is passed, which exits 1 if any row for an assignment that has a bank file is `手薄`.
- [ ] **Step 4:** Run `npx playwright test --trace off`, `npx vitest run`, `npm run mistakes:stats`, `npm run lint` and `npm run typecheck`. Expected: all pass, and solutions.spec still has its 9 tests.
- [ ] **Step 5:** Commit `feat: 保存庫の検証と集計のコマンドを追加`.

### Tasks 3–6: Bank content (one task per pair of assignments)

The same procedure applies to each task, with only the assignments changing:
- **Task 3:** `html-01-heading`, `html-02-list`
- **Task 4:** `css-01-color`, `css-02-box`
- **Task 5:** `js-02-calc`, `js-03-variables`
- **Task 6:** `mini-01-profile`, `js-01-loop`. Include at least one `while (true)` or a non-terminating `for` entry. Label it with whatever the runner actually produces after its loop guard or timeout, and check that by running it.

**Files:** Create `content/mistakes/<id>.yaml` for each assignment in the task. Touch nothing else.

**Interfaces:** Consumes the file format from Task 1 and the commands from Task 2.

- [ ] **Step 1:** Read the assignment YAML, its lesson(s) under `content/lessons/`, and its reference solution in `tests/fixtures/solutions/<id>.json`.
- [ ] **Step 2:** Act as a beginner learner who makes mistakes. Write at least 34 entries per assignment, so some can be dropped. Use at least 6 of the types and include 2–3 `correct` entries, written differently from the fixture. Mistakes must be realistic for someone at that day of the course:
  - full-width symbols or spaces,
  - a missing closing tag or brace,
  - a misread statement,
  - a wrong tab (for example CSS written in the HTML tab),
  - a partial answer,
  - copied-looking code that uses syntax not taught yet,
  - a reflection that contradicts the code.
  Make each entry a distinct mistake, not a variation of a word.
- [ ] **Step 3:** Run `npm run mistakes:verify`. For each failure, decide whether the label or the submission is wrong. Fix it, or delete the entry if it isn't a clean example. Never edit the assignment. Repeat until all pass.
- [ ] **Step 4:** Run `npm run content:check` and `npm run mistakes:stats`. Expected: no errors, and the task's assignments are not `手薄`.
- [ ] **Step 5:** Commit `content: <assignment ids> の間違い方を追加`. In the report, list any entries you deleted and any grader behavior you found surprising. Those are candidates for later criteria fixes. Do not fix them in this plan.

### Task 7: Strict stats in CI

**Files:** Modify `.github/workflows/*.yml` (the existing CI job). Add a step after the content check that runs `npm run mistakes:stats -- --strict`.

- [ ] **Step 1:** Add the step.
- [ ] **Step 2:** Run `npm run mistakes:stats -- --strict` locally. Expected: exit 0, with all 8 assignments at 30 or more entries, 6 or more types and 2 or more `correct`.
- [ ] **Step 3:** Commit `ci: 保存庫の件数を確認する`.
