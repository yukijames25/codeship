# AI 学習者の通し試験（計画4） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build everything the learner-sim loop needs except running it:
- a `npm run sim -- <cmd>` CLI that shows the course as text, using the same parts and wording as the real screens;
- a per-item "syllabus" with an off-syllabus checker;
- an isolated `claude -p` learner runner;
- three persona prompts;
- a `summary.md` template and a supervisor prompt.

**Architecture:**
- The CLI lives in `scripts/sim/`. It loads whatever lessons and assignments exist with `loadAllLessons` / `loadAllAssignments`, orders them with `buildCourse`, renders text, runs code in headless Chromium through `tests/helpers/browser-runner.ts`, and grades with `gradeSubmission`. It never touches the DB.
- All run and submit execution goes through one function, `runForSim`. Plan 3's probes plug in there with a one-line change.
- State lives in `sim-runs/<runId>/<persona>/` (gitignored). Submissions go to `submissions.jsonl` and every CLI call goes to `commands.jsonl`.
- The learner is a separate `claude -p` process (model sonnet) whose cwd is an empty folder outside the repo. It can use only a `sim` wrapper on `PATH` plus file tools confined to that folder. Its `stream-json` transcript is written into the run folder.
- Strings the CLI shares with the screens move into one plain module (`src/lib/screen-text.ts`) that both import, so they cannot drift apart.

**Tech Stack:** TypeScript, tsx, Vitest, Playwright 1.63 (Chromium at `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`), esbuild, react-markdown + remark-gfm + `react-dom/server` (lesson text), node-html-parser, postcss, acorn + acorn-walk, Claude Code CLI 2.1.x.

**Spec:** `docs/superpowers/specs/2026-12-04-learner-sim-design.md` (all of it; §4.1, §4.2, §5 and §5.5 drive this plan). Context: the plan 3 spec `docs/superpowers/specs/2026-12-04-grading-accuracy-design.md` §4.1 (`RunResult.dom`, `probesFor`).

## Global Constraints

- No DB, login or Supabase access anywhere in `scripts/sim/`. Cost ¥0: no paid API keys. The learner uses the Max plan through the `claude` CLI.
- No new npm dependencies.
- `sim-runs/` is in `.gitignore`. Nothing under it is ever committed.
- **No content-specific code.** No lesson id, assignment id, day number or assignment count is hard-coded in `scripts/sim/`. A new week must need no CLI change, only new files in `content/`. Tests prove this with a fixture content folder (Task 2).
- CLI output is plain text. Any wording that also appears on a screen comes from `src/lib/screen-text.ts` or from the same function the screen calls (`scoreLabel`, `writeInLabel`, `nextLinkFor`).
- Learner-facing copy: やさしい日本語の です・ます体, the same terms as the lessons (実行結果 = the page, 出力 = the console, HTML / CSS / JS タブ).
- Learner model: `sonnet`. Supervisor: an Opus subagent started by the main session. Learners never start subagents.
- Personas for round 1: `literal` (文章をそのまま受け取る人), `skimmer` (読み飛ばす人), `ime` (日本語入力のまま打ちがちな人). The keyboard persona comes in round 2 (§5.5) and is not built here.
- Out of scope: running the loop, changing the grader, the runner or `content/` (that is plan 3), changing the mistake-bank schema.
- Next.js 16 differs from your training data. Before editing any file under `src/app/`, read the relevant guide in `node_modules/next/dist/docs/` and heed deprecation notices (AGENTS.md).
- Do not move or rename `tests/helpers/browser-runner.ts`, `src/lib/runner/*` or `src/lib/grading/*`. Plan 3 is editing them in parallel. Import them as they are.

## Interfaces with plan 3 (probes)

- Plan 3 adds `probesFor(assignment)` and an optional `RunResult.dom`, and makes the Chromium helper accept probes.
- In plan 4, the **only** place that runs learner code is `runForSim(page, files, assignment)` in `scripts/sim/browser.ts`. `try` calls it with `assignment = null`. `run` and `submit` call it with the assignment.
- Today its body is `return runFiles(page, files);` with the comment `// plan 3: runFiles(page, files, assignment ? probesFor(assignment) : undefined)`. Plugging plan 3 in means replacing that one line, plus its import.
- `submit` validates the run with `submissionRequestSchema` (as the server does) and passes the parsed `run` to `gradeSubmission`. When plan 3 adds `dom` to that schema, grading in the sim picks it up with no further change.
- The JSONL keeps the whole `RunResult`, so `dom` is logged automatically.

## Review Focus

1. **A learner passes a folder outside its work folder** (`../..`, or an absolute path into the repo such as `tests/fixtures/solutions`). The CLI must refuse with a Japanese message and run nothing, or the sim leaks model answers. Pinned in Task 2 (`resolveLearnerDir`).
2. **Learner code with an endless loop or a syntax error.** `run` and `submit` must return the loop-limit or error text the screen shows, within the runner timeout, never hang. Pinned in Task 4 (Playwright spec).
3. **Full-width characters** (U+3000, `；`, `（`) in learner files must reach the runner, the grader and the JSONL byte-for-byte. The IME persona's mistakes are only worth something if nothing trims them. Pinned in Task 6.
4. **Isolation fails silently.** The learner starts with extra tools, MCP servers, skills, CLAUDE.md, or a model other than sonnet, or it runs a Bash command that is not `sim`. The runner must stop before the first learner turn on a bad init event, and record every non-`sim` Bash call as a violation. Pinned in Task 8.
5. **A partial work folder.** Only `js` was written, or the folder does not exist. A missing file counts as an empty tab. A missing folder gives 「フォルダ『x』が見つかりません」, not a stack trace. Pinned in Task 4.

---

### Task 1: Shared screen wording

**Files:**
- Create: `src/lib/screen-text.ts`
- Modify: `src/app/assignments/[id]/result-view.tsx`: import `scoreLabel` and the judgment labels from the new module, and re-export `scoreLabel` so `submission-area.tsx` keeps working.
- Modify: `src/app/assignments/[id]/workspace.tsx` and `src/app/lessons/_components/try-example.tsx`: delete the local `errorText` and use `runErrorText`. Use the constants for the fixed output phrases.
- Modify: `src/app/assignments/page.tsx`: use `dayHeading` and `progressLabel`.
- Test: `tests/unit/screen-text.test.ts`

**Interfaces:**
- Produces (all in `src/lib/screen-text.ts`, pure, no React):
  - `scoreLabel(r: { score: number; maxScore: number; status: "graded" | "partial" }): string` (moved, unchanged)
  - `JUDGMENT_LABEL: { ok: "✓ できています"; pending: "保留"; violated: "✗ できていません" }`
  - `runErrorText(error: string): string` (the `LOOP_LIMIT_ERROR` mapping, moved)
  - `RUN_TEXT = { timedOut: "実行に時間がかかりすぎたので止めました", empty: "（出力はありません）" }` (workspace)
  - `TRY_TEXT = { timedOut: "時間がかかりすぎたので止めました。", empty: "表示するものはありませんでした。" }` (try-example)
  - `dayHeading(day: number, kind: "course" | "lesson"): string`. For `"course"`: day 0 → `はじめに`, otherwise `${day}日目の目安`. For `"lesson"`: day 0 → `はじめに`, otherwise `${day}日目の解説`.
  - `progressLabel(p: { bestScore: number | null; maxScore: number; latestStatus: "graded" | "partial" | null }): string`. Gives `未提出`, or `最高点 x/y` with a `（暫定）` suffix when partial.

- [ ] **Step 1:** Read `node_modules/next/dist/docs/` for client components, because `workspace.tsx` and `try-example.tsx` are `"use client"`. No Next API changes; only imports change.
- [ ] **Step 2: Write the failing test.** `tests/unit/screen-text.test.ts`:
  - `scoreLabel({score:7,maxScore:10,status:"partial"})` → `"暫定 7/10点（考察の採点は準備中です）"`
  - `runErrorText("CODESHIP_LOOP_LIMIT")` → `"ループが長すぎたので止めました（無限ループになっていませんか？）"`, and `runErrorText("x")` → `"x"`
  - `dayHeading(0,"course")` → `"はじめに"`, `dayHeading(3,"lesson")` → `"3日目の解説"`
  - `progressLabel({bestScore:null,...})` → `"未提出"`, and partial → `"最高点 7/10（暫定）"`
  - Render `ResultView` with `renderToStaticMarkup` (as `tests/unit/lesson-markdown.test.tsx` does) for one ok, one pending and one violated judgment. Assert the markup contains `できています`, `保留`, `できていません` and `-3点`. This proves the screen still uses the shared labels.
- [ ] **Step 3:** Run `npx vitest run tests/unit/screen-text.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 4:** Create the module, and switch the four screen files to it. Keep every visible string byte-identical. In `ResultView`, the `✓ `/`✗ ` prefix stays inside its `aria-hidden` span, so split the label on the first space there.
- [ ] **Step 5:** Run `npx vitest run && npm run typecheck && npm run lint`. Expected: all pass. Existing screen tests (`workspace-initial-tab`, `lesson-markdown`, `today-task`) are unchanged.
- [ ] **Step 6: Commit.** `refactor: 画面の文言を src/lib/screen-text.ts にまとめる`

---

### Task 2: CLI skeleton, state folder and `course`

**Files:**
- Create: `scripts/sim/cli.ts` (entry: `main(process.argv.slice(2))`, sets `process.exitCode`)
- Create: `scripts/sim/app.ts` (command table and `runCommand`)
- Create: `scripts/sim/content.ts`, `scripts/sim/state.ts`, `scripts/sim/paths.ts`, `scripts/sim/course-text.ts`
- Create: `tests/unit/sim/fixtures/content/{lessons,assignments}/`. Use two days of tiny lessons and assignments, plus a `day9-extra.md` lesson and a day-9 assignment, to prove that new weeks need no code.
- Test: `tests/unit/sim/course.test.ts`, `tests/unit/sim/paths.test.ts`
- Modify: `package.json` (add `"sim": "tsx scripts/sim/cli.ts"`), `.gitignore` (add `/sim-runs/` under `# misc`)

**Interfaces:**
- Produces:
  - `interface SimContent { lessons: Lesson[]; assignments: Assignment[]; course: CourseDay[] }`
  - `loadSimContent(root?: string): SimContent`. It reads `<root>/content/lessons` and `<root>/content/assignments`. The default root is `process.cwd()`.
  - `type SimRun = (files: TryFiles, assignment: Assignment | null) => Promise<RunResult>`
  - `interface SimDeps { content: SimContent; stateDir: string; callerCwd: string; workDir: string | null; now: () => Date; withRunner: <T>(fn: (run: SimRun) => Promise<T>) => Promise<T> }`
  - `runCommand(argv: string[], deps: SimDeps): Promise<{ exitCode: number; output: string }>`. Every call appends `{ ts, argv, exitCode, output }` to `<stateDir>/commands.jsonl`. Exit codes: 0 = ok; 1 = learner-facing error (Japanese message in `output`); 2 = internal error (stack trace in `output` and in the JSONL).
  - `depsFromEnv(env: NodeJS.ProcessEnv): SimDeps`. Reads the following variables:
    - `SIM_STATE_DIR` (default `<repo>/sim-runs/manual/manual`);
    - `SIM_WORK_DIR` (default `null`, which means no folder restriction; for manual use only);
    - `INIT_CWD` (npm sets it to where `sim` was called), falling back to `process.cwd()`, for `callerCwd`.
  - `resolveLearnerDir(arg: string, deps: SimDeps): { ok: true; dir: string } | { ok: false; message: string }`. It resolves `arg` against `callerCwd`. When `workDir` is set, the result must be inside it after `fs.realpathSync` of the nearest existing ancestor. Otherwise it gives `「<arg>」は使えません。作業用のフォルダの中のフォルダを指定してください`.
  - `state.ts`:
    - `readState(stateDir): { readLessons: string[] }` and `markRead(stateDir, lessonId)` (`state.json`);
    - `appendJsonl(file, record)`, `readJsonl<T>(file): T[]`;
    - `SubmissionRecord` (defined in Task 6; `course` reads only `assignmentId`, `result.score`, `result.maxScore`, `result.status`).
  - `formatCourse(content: SimContent, readLessons: string[], submissions: Pick<SubmissionRecord, "assignmentId" | "result">[]): string`
- Help text (exact copy; printed for no args, `help`, or an unknown command, the last with exit 1):

```
codeship の練習用の道具です。画面のかわりに、次の命令を使います。
  sim course                          学ぶ順の一覧（「課題」の画面）
  sim lesson <解説の名前>               解説を読む（読むと ✓ が付きます）
  sim try <解説の名前> <番号> [フォルダ]  解説の「動かしてみる」を動かす
  sim assignment <課題の名前>           課題の画面を開く（書く場所のフォルダができます）
  sim run <課題の名前> <フォルダ>        「実行」ボタン
  sim submit <課題の名前> <フォルダ>     「提出」ボタン
タブと考察の欄は、フォルダの中のファイルです:
  HTML タブ = html　CSS タブ = css　JS タブ = js　考察 = reflection.txt
```

- `course` format: one block per day with heading `dayHeading(day,"course")`. Each item is on one line:
  - lesson: `  解説『<title>』 ✓  → sim lesson <id>` (the ` ✓` only when read);
  - assignment: `  <title>　<progressLabel>  → sim assignment <id>`.
  - Best score = max `result.score` over this persona's records. `latestStatus` = the status of the last record.

- [ ] **Step 1: Write the failing tests.**
  - `course.test.ts`, using the fixture content:
    - the output has the `はじめに`, `1日目の目安` and `9日目の目安` headings in order;
    - a read lesson shows ` ✓`;
    - an assignment with records `[score 4, score 10 partial]` shows `最高点 10/10（暫定）`;
    - an unsubmitted one shows `未提出`.
  - `runCommand(["course"])` appends one line to `commands.jsonl` with `exitCode: 0`.
  - `runCommand(["nope"])` gives exit 1 and output starting with `codeship の練習用の道具です。`.
  - `paths.test.ts`, with `workDir=/tmp/x/work`, `callerCwd=/tmp/x/work`:
    - `"a1"` ok;
    - `"../.."` refused;
    - `"/home/user/codeship/tests"` refused;
    - a symlink inside `work` pointing outside is refused.
- [ ] **Step 2:** Run `npx vitest run tests/unit/sim`. Expected: FAIL.
- [ ] **Step 3:** Implement the files above. The command table in `app.ts` is a `Record<string, (args, deps) => Promise<string>>`, so later commands are new entries. Learner-facing errors are thrown as `class SimUserError extends Error` and become exit 1.
- [ ] **Step 4:** Run `npx vitest run tests/unit/sim`. Expected: PASS. Then run `npm run --silent sim -- course`. Expected: the real course list (9 lessons, 8 assignments), and `sim-runs/manual/manual/commands.jsonl` exists. `git status` must not list `sim-runs/`.
- [ ] **Step 5: Commit.** `feat(sim): sim の骨組みと course 命令`

---

### Task 3: `lesson` (lesson body as text, numbered try examples)

**Files:**
- Create: `scripts/sim/lesson-text.tsx`
- Test: `tests/unit/sim/lesson-text.test.ts`
- Modify: `scripts/sim/app.ts` (register `lesson`)

**Interfaces:**
- Consumes: `SimContent`, `markRead`, `nextAfterLesson` / `nextLinkFor` from `src/lib/course.ts`, `dayHeading`.
- Produces:
  - `extractTryExamples(body: string): TryFiles[]`. Takes the validated try fences in body order. Use the same rule as `isValidatedFence` in `lesson-markdown.tsx`: three backticks at the start of a line, with the lang exactly `try` / `try-html` / `try-css` / `try-js`. Each one goes through `parseTryBlock`. Example N is `[N-1]`.
  - `markdownToText(md: string, opts?: { lessonId?: string }): string`. This is the renderer below. With `lessonId`, try fences become numbered examples. Without it, they render as plain code. Task 6 reuses it for assignment statements.
  - `codeFrame(code: string): string`. The ここから/ここまで frame below.
  - `formatLesson(lesson: Lesson, content: SimContent): string`

**Format decisions:**
- Render with `renderToStaticMarkup(<ReactMarkdown remarkPlugins={[remarkGfm]} components={{ pre: … }}>)`, then walk the HTML with node-html-parser into text:
  - `h1`/`h2` → `■ x`, `h3`+ → `□ x`
  - `p` → a paragraph with a blank line after it
  - `ul li` → `・x`, `ol li` → `1. x`
  - tables: one row per line, cells joined with ` | `
  - `strong` and inline `code` → their plain text (no markers, as on screen)
  - other `pre` → the code between lines `----- コードここから -----` and `----- コードここまで -----`
- A validated try fence becomes:
  - a line `【動かしてみる N】（sim try <lessonId> N）`;
  - then, for each non-empty part in html, css, js order, a line `HTML タブ:` / `CSS タブ:` / `JS タブ:`;
  - then the code inside the same ここから/ここまで lines.
- Header: `dayHeading(day,"lesson")`, then the title. Footer: `nextLinkFor(...).label` + `  → sim lesson <id>` or `→ sim assignment <id>`. When there is no next item, the label alone (`課題一覧へ`) + `  → sim course`.
- Showing a lesson marks it read. The screen marks it read on 「読んだ ✓」 or 「次へ」. The sim has no buttons, so it treats display as read. Unknown id → exit 1 with `解説「<id>」は見つかりません`.

- [ ] **Step 1: Write the failing tests.**
  - On a body with one `try` fence (html+js), one `try-css` fence, one indented fence and one ```` ```js ```` fence, `extractTryExamples` returns 2 items, and item 0 has html and js set.
  - `formatLesson` on the fixture contains `【動かしてみる 2】（sim try`, `■ ` headings, a table row `全角（コードでは使えない） | 半角（コードで使う）` (put that row in the fixture), and no `**` or backticks.
  - For every real lesson in `loadAllLessons()`, the number of `【動かしてみる` lines equals `extractTryExamples(body).length`. Today that totals 16.
  - After `runCommand(["lesson", id])`, `readState(...).readLessons` includes the id.
- [ ] **Step 2:** Run `npx vitest run tests/unit/sim/lesson-text.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `extractTryExamples` and `formatLesson`, and register `lesson`.
- [ ] **Step 4:** Run the tests. Expected: PASS. Then run `npm run --silent sim -- lesson day0-how-to-use` and read it as a beginner would. The table and the two examples must be readable.
- [ ] **Step 5: Commit.** `feat(sim): lesson 命令（解説の本文と番号つきの例）`

---

### Task 4: Chromium runner, `try` and `run`

**Files:**
- Create: `scripts/sim/browser.ts`, `scripts/sim/run-text.ts`
- Test: `tests/unit/sim/run-text.test.ts`, `tests/browser/sim-runner.spec.ts`
- Modify: `scripts/sim/app.ts` (register `try` and `run`; `depsFromEnv` uses `withSimBrowser`)

**Interfaces:**
- Consumes: `setupRunnerPage` and `runFiles` from `tests/helpers/browser-runner.ts` (imported, not moved), `hasVisiblePreview` from `src/lib/runner/run-try-example.ts`, and `RUN_TEXT`, `TRY_TEXT`, `runErrorText`.
- Produces:
  - `runForSim(page: Page, files: TryFiles, assignment: Assignment | null): Promise<RunResult>`. This is the single execution seam (see "Interfaces with plan 3"). Its body is one `runFiles` call with the plan-3 comment.
  - `withSimBrowser<T>(fn: (run: SimRun) => Promise<T>): Promise<T>`. It launches `chromium` from `@playwright/test` headless, makes one page, calls `setupRunnerPage`, binds `runForSim`, and always closes the browser.
  - `readLearnerFiles(dir: string): { html: string; css: string; js: string; reflection: string }`. It reads `html`, `css`, `js` and `reflection.txt` as UTF-8 with no trimming, and a missing file is `""`. A missing dir throws `SimUserError("フォルダ『<arg>』が見つかりません")`.
  - `formatRunOutput(r: RunResult): string`. This is the `run` screen. It prints:
    - `■ 実行結果（ページの文字）`, then `bodyText` (or `（何も表示されていません）` when empty);
    - then `■ 出力`, then the same branches as `RunOutput` in `workspace.tsx`: `RUN_TEXT.timedOut` alone; or `RUN_TEXT.empty`; or the logs (one per line) followed by `runErrorText(e)` for each error.
  - `formatTryOutput(n: number, files: TryFiles, r: RunResult): string`. This is the try example. It prints `【動かしてみる N の結果】`. When `hasVisiblePreview(files)`, it adds `■ 実行結果（ページの文字）` + `bodyText`. Then the `TryExample` branches: `TRY_TEXT.timedOut`, the errors, the logs, and `TRY_TEXT.empty` when nothing at all is shown.
- `try <lessonId> <n> [dir]`:
  - Without `dir`, run example n as written.
  - With `dir` that does not exist yet, create it (via `resolveLearnerDir`) holding the example's `html`/`css`/`js`, print `フォルダ『<dir>』に例をコピーしました。書きかえてから、もう一度同じ命令で動かせます。`, and run it.
  - With an existing `dir`, run its files.
  - Deleting the folder plays the role of 「元に戻す」.
  - Errors: a bad n gives `この解説の「動かしてみる」は 1〜<count> 番です`, also for full-width digits, which are not parsed.
- `run <id> <dir>`: unknown id → `課題「<id>」は見つかりません`. Otherwise `formatRunOutput(await run(files, assignment))`.

- [ ] **Step 1: Write the failing tests.**
  - `run-text.test.ts` (pure):
    - `timedOut` → exactly `RUN_TEXT.timedOut` under `■ 出力`;
    - logs `["a",""]` plus error `CODESHIP_LOOP_LIMIT` → `a`, an empty line, then the loop message;
    - for try, a JS-only example with no output gives `TRY_TEXT.empty` and no `実行結果` section.
  - `sim-runner.spec.ts` (Playwright `page` fixture → `setupRunnerPage` → `runForSim`):
    - `console.log(1+1)` → `logs` `["2"]`;
    - `while(true){}` → errors include `CODESHIP_LOOP_LIMIT` and `timedOut` false, with `test.setTimeout(20_000)`;
    - `<h1>見出し</h1>` → `bodyText` contains `見出し`.
  - A unit test with a fake `withRunner`: a folder holding only `js` runs with `html` and `css` empty, and a missing folder gives exit 1 with `フォルダ『nope』が見つかりません`.
- [ ] **Step 2:** Run `npx vitest run tests/unit/sim && npx playwright test tests/browser/sim-runner.spec.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement and register the commands.
- [ ] **Step 4:** Rerun both commands. Expected: PASS. Manual check: `npm run --silent sim -- try day5-js-intro 1` prints the example's 出力.
- [ ] **Step 5: Commit.** `feat(sim): try と run 命令（本物のランナーを Chromium で動かす）`

---

### Task 5: Syllabus and off-syllabus checker

**Files:**
- Create: `scripts/sim/syllabus.ts`, `scripts/sim/syllabus-cli.ts`
- Test: `tests/unit/sim/syllabus.test.ts`
- Modify: `package.json` (`"sim:syllabus": "tsx scripts/sim/syllabus-cli.ts"`). This script is deliberately not reachable through `sim`, so the learner cannot list the syllabus.

**Interfaces:**
- Produces:
  - `interface Constructs { tags: string[]; cssProps: string[]; js: string[] }` (each sorted and unique)
  - `extractFromCode(kind: "html" | "css" | "js", code: string): { constructs: Constructs; unparsed: boolean }`
    - html: tag names (lowercase) via node-html-parser. Inline `<style>` text → css; inline `<script>` text and `on*` attribute values → js.
    - css: `decl.prop` (lowercase) via postcss. On a parse error, fall back to the regex `/([a-z-]+)\s*:/g` and set `unparsed: true`.
    - js: walk the acorn AST (`ecmaVersion: "latest"`, script then module) and record:
      - every `node.type`;
      - `VariableDeclaration:<kind>`;
      - `<Binary|Logical|Assignment|Update|Unary>Expression:<operator>`;
      - `call:<dotted callee>` (e.g. `call:console.log`, `call:document.querySelector`; skip computed members);
      - `prop:<name>` for non-computed member properties that are not callees (e.g. `prop:textContent`).
      - On a parse error, return empty with `unparsed: true`.
  - `extractFromItem(item: CourseItem): Constructs`. The sources:
    - lesson body: every fenced block (by lang: `html`/`try-html` → html, `css`/`try-css` → css, `js`/`javascript`/`try-js` → js, `try` → `parseTryBlock`; unlabeled → all three, ignoring `unparsed`) and every inline code span (all three extractors, plus `/<\/?([a-z][a-z0-9]*)/gi` for tags and `/^[a-z]+(-[a-z]+)*$/` → cssProps);
    - assignment: the statement, by the same rules, plus the three starter files.
  - `buildSyllabus(content: SimContent): Map<string, Constructs>`. Key = item id. Value = the cumulative union over the flattened course, up to and including that item.
  - `interface OffSyllabus { tags: string[]; cssProps: string[]; js: string[]; unparsed: ("html" | "css" | "js")[] }`
  - `checkOffSyllabus(syllabus: Map<string, Constructs>, assignmentId: string, files: { html: string; css: string; js: string }): OffSyllabus`. It returns the submission's constructs minus the syllabus at that assignment.
  - `syllabus-cli.ts`:
    - `npm run sim:syllabus -- <itemId>` prints that item's cumulative list.
    - `npm run sim:syllabus -- --solutions` checks each `tests/fixtures/solutions/<id>.json` and prints any flags. A flag there is a finding for the supervisor, not a test failure.
- [ ] **Step 1: Write the failing tests**, using the fixture content from Task 2. Its day-1 lesson shows `<h1>` and `color: red;`, and its day-2 lesson shows a `for` loop with `console.log`.
  - The day-1 assignment's syllabus has tags `h1` and cssProps `color`, and no `ForStatement`.
  - The day-2 assignment's syllabus has `ForStatement`, `VariableDeclaration:let`, `UpdateExpression:++` and `call:console.log`.
  - `checkOffSyllabus(day2Assignment, { js: "let i=0; while(i<3){i++}" })` → js includes `WhileStatement` and `BinaryExpression:<`. It does not include `ForStatement`.
  - Full-width `；` in css → `unparsed` includes `css`, and the regex fallback still finds `color`.
  - JS with a syntax error → `unparsed` includes `js`, and nothing is thrown.
  - Adding the day-9 fixture items changes no code: `buildSyllabus` has entries for them.
- [ ] **Step 2:** Run `npx vitest run tests/unit/sim/syllabus.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the functions above.
- [ ] **Step 4:** Run the tests. Expected: PASS. Run `npm run sim:syllabus -- js-01-loop` and `npm run sim:syllabus -- --solutions`, and paste their output into the task report.
- [ ] **Step 5: Commit.** `feat(sim): 解説ごとの「ここまでに出てきた書き方」と、教材に無い書き方の検出`

---

### Task 6: `assignment` and `submit`, with the JSONL log

**Files:**
- Create: `scripts/sim/assignment-text.ts`
- Test: `tests/unit/sim/assignment.test.ts`
- Modify: `scripts/sim/app.ts`, `scripts/sim/state.ts` (the `SubmissionRecord` type)

**Interfaces:**
- Consumes: `writeInLabel`, `JUDGMENT_LABEL`, `scoreLabel`, `submissionRequestSchema`, `gradeSubmission`, `BAD_REQUEST_MESSAGE` / `LIMIT_MESSAGE` / `NOT_FOUND_MESSAGE`, `DAILY_SUBMISSION_LIMIT`, `todayInTokyo`, `buildSyllabus` / `checkOffSyllabus`, `readLearnerFiles`, `runForSim` (via `withRunner`).
- Produces:
  - `formatAssignment(a: Assignment, content: SimContent): string`, in screen order:
    - `dayHeading(a.day,"course")`;
    - the title;
    - `書く場所: <writeInLabel>　→ フォルダ <id> の中の <html|css|js> に書きます`;
    - `わからなくなったら → 解説『<title>』を読み直す（sim lesson <id>）`;
    - `■ 課題` and the statement, rendered with the Task 3 markdown-to-text function;
    - `■ 採点基準（<points>点満点）` with `・<condition>　-<deduct>点` lines;
    - `■ 考察：<reflectionPrompt>　→ フォルダ <id> の中の reflection.txt に書きます`;
    - `■ 最初のコード` showing each non-empty starter file with the Task 3 code frame.
  - `assignment <id>`: when `<callerCwd>/<id>` does not exist, create it with `html`, `css` and `js` from the starter (empty files included) and an empty `reflection.txt`, then print `フォルダ <id> を用意しました（最初のコードが入っています）`. When the folder exists, leave it untouched and print `フォルダ <id> には、前に書いた内容が残っています`. This mirrors the draft on the real screen.
  - `formatResult(r: GradeResult): string`:
    - the first line is `scoreLabel(r)`;
    - then per judgment: `<JUDGMENT_LABEL[status]>　<condition>`. Violated rows add `　-<deduct>点`, then the indented (4 spaces) `explain` line, then `note` when present.
  - `interface SubmissionRecord { ts: string; runId: string; persona: string; assignmentId: string; attempt: number; contentVersion: string; html: string; css: string; js: string; reflection: string; run: RunResult; result: GradeResult; offSyllabus: OffSyllabus }`. It is appended to `<stateDir>/submissions.jsonl`. `runId` and `persona` are the last two segments of `stateDir`. `attempt` counts per assignment, starting at 1.
  - `submit <id> <dir>`, which follows `handleSubmission`'s order:
    1. unknown id → `NOT_FOUND_MESSAGE`;
    2. read the files, then `run`;
    3. `submissionRequestSchema.safeParse({assignmentId, ...files, run})`. Failure → `BAD_REQUEST_MESSAGE` + newline + `書いた内容はフォルダに残っています`, with exit 1 and no record;
    4. this persona's records with `todayInTokyo(ts) === todayInTokyo(now)` ≥ `DAILY_SUBMISSION_LIMIT` → `LIMIT_MESSAGE`, with exit 1;
    5. `gradeSubmission(assignment, parsed)`;
    6. append the record;
    7. print `formatResult`.
  - Off-syllabus flags go only into the JSONL. The real screen does not show them.
- [ ] **Step 1: Write the failing tests.** Use a fake `withRunner` that returns a canned `RunResult` and the fixture content.
  - `formatAssignment` contains `書く場所: CSS タブ（CSS）` for a css assignment, and `採点基準（10点満点）`.
  - Running `assignment` twice creates the folder once. The second output says `前に書いた内容が残っています`, and a file edited in between is unchanged.
  - `submit` of a correct fixture solution prints `10/10点` (or the `暫定` label when the assignment has an `ai` criterion), and appends a record with `attempt: 1`. A second submit gives `attempt: 2`.
  - A violated criterion shows `✗ できていません`, `-<n>点`, and its explain text indented.
  - A css file containing `color：red；` and a U+3000 space reaches the fake runner's `files.css` and `record.css` byte-identical (`toBe`, not normalized).
  - 50 records dated today → the 51st submit prints `LIMIT_MESSAGE` and appends nothing.
  - A 50,001-character `js` → `BAD_REQUEST_MESSAGE`.
  - `course` after a submit shows `最高点`.
- [ ] **Step 2:** Run `npx vitest run tests/unit/sim/assignment.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement and register both commands.
- [ ] **Step 4:** Run `npx vitest run tests/unit/sim && npm run typecheck`. Expected: PASS. Manual end-to-end check from a temp folder outside the repo:
  - `cd $(mktemp -d)`;
  - run `npm --prefix /home/user/codeship run --silent sim -- assignment js-01-loop`;
  - write a loop into `js-01-loop/js`;
  - run `submit js-01-loop js-01-loop`. Expected: a score line and judgments, plus one line in `sim-runs/manual/manual/submissions.jsonl`.
- [ ] **Step 5: Commit.** `feat(sim): assignment と submit 命令、提出の JSONL`

---

### Task 7: Persona prompts

**Files:**
- Create: `scripts/sim/prompts/learner-base.md`, `scripts/sim/prompts/persona-literal.md`, `scripts/sim/prompts/persona-skimmer.md`, `scripts/sim/prompts/persona-ime.md`
- Create: `scripts/sim/prompts.ts`
- Test: `tests/unit/sim/prompts.test.ts`

**Interfaces:**
- Produces:
  - `type PersonaId = "literal" | "skimmer" | "ime"`, and `PERSONAS: readonly PersonaId[]`
  - `learnerSystemPrompt(persona: PersonaId): string`. It is `learner-base.md` + `\n\n` + `persona-<id>.md`. Unknown persona → throw.
  - `KICKOFF_PROMPT = "codeship で、プログラミングの勉強を始めます。まず sim course で、学ぶ順の一覧を見てください。"`
  - `resumePrompt(hint: string): string` → `メンターからの返事です:\n${hint}\n\n続きから進めてください。`
- `learner-base.md` must say all of the following. Write it in plain Japanese as second-person instructions. Persona files add behavior only.
  1. あなたは、IT の知識もプログラミングの書き方もまったく無い人です。ブラウザ、タブ、ファイル、フォルダ、拡張子、キーボードの記号の名前（セミコロン、波かっこ など）を知りません。知っているのは、`sim` が見せる教材に書いてあることだけです。
  2. 英語の単語（`color`、`padding` など）は、教材に説明が無ければ意味がわかりません。
  3. コードは、教材の例をまねることでしか書けません。教材に無い書き方は思いつきません。前から知っていた知識は使いません。
  4. 言葉や指示がわからないときは、推測で進めずに、`notes.md` に書きます。
  5. 使えるのは `sim` の命令と、このフォルダの中のファイルを読む・書くことだけです。最初に `sim` だけを打つと、使い方が出ます。
  6. The order: `sim course` → 一覧の順に、解説を読む（`sim lesson`）→ 例を動かす（`sim try`、書きかえてもよい）→ 課題を開く（`sim assignment`）→ 書く → `sim run` → `sim submit`。点数が満点でなければ、結果を読んで直して、また提出します。Go at a beginner's pace and do not skip the reading.
  7. The `notes.md` format, written on the spot (例を含める):

     ```
     ## <解説か課題の名前>
     - わからない言葉: 〇〇（どこで見たか）
     - 迷ったこと: …
     - メンターに聞きたいこと: …
     ```

  8. The stuck protocol: 自力で抜けられないとき（同じ課題で何回直しても点が上がらない、何をすればよいかわからない）は、`notes.md` に `- メンターに聞く: <質問>` と1行書いて、そこで止まります。The final message of the turn is just `メンターに聞く`. Do not continue until a reply arrives.
  9. When every item in `sim course` shows full marks, write `- おわり` in `notes.md` and stop.
- Persona deltas, each with its likely-mistake list:
  - `literal`:
    - takes every sentence literally: a 「好きな色」 is written in Japanese words such as 赤, and 「見出しと文章」 is copied as those exact words;
    - copies example values unchanged;
    - does exactly what the statement says, no more;
    - is confused by words used in two senses.
  - `skimmer`:
    - reads headings and code first and skips the explanatory text;
    - starts the assignment before reading the whole lesson;
    - misses conditions written mid-paragraph (number ranges, where to write);
    - submits early and fixes from the result text.
  - `ime`:
    - leaves the Japanese input mode on: writes `（）`, `；`, `”`, `：` and a full-width space (U+3000) by mistake about one time in three when typing code by hand, especially right after Japanese text;
    - does not see the difference until the result or the lesson on 全角と半角 points to it;
    - when fixing, sometimes fixes only the one character mentioned.
- [ ] **Step 1: Write the failing tests.**
  - For each persona, `learnerSystemPrompt(p)` contains `notes.md`, `メンターに聞く`, `sim course` and `教材の例をまねる`.
  - It does not contain `content/`, `tests/` or `/home/user`. The learner must not learn where the repo is.
  - `learnerSystemPrompt("x" as PersonaId)` throws.
  - `resumePrompt("ヒント")` starts with `メンターからの返事です:`.
- [ ] **Step 2:** Run `npx vitest run tests/unit/sim/prompts.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Write the four Markdown files and `prompts.ts`, which reads them with `fs.readFileSync` relative to `import.meta.url`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sim): 学習者の共通の前提と3人のペルソナ`

---

### Task 8: Learner runner (isolated `claude -p`)

**Files:**
- Create: `scripts/sim/learner/claude-args.ts`, `scripts/sim/learner/transcript.ts`, `scripts/sim/learner/run-learner.ts`
- Test: `tests/unit/sim/learner.test.ts`
- Modify: `package.json` (`"sim:learner": "tsx scripts/sim/learner/run-learner.ts"`)

**Interfaces:**
- Consumes: `learnerSystemPrompt`, `KICKOFF_PROMPT`, `resumePrompt`, `loadSimContent`, `readJsonl`, `SubmissionRecord`.
- Produces:
  - `buildClaudeArgs(o: { sessionId: string; resume: boolean; systemPrompt: string }): string[]`. The exact flags, checked against `claude --help` (2.1.336):
    ```
    -p --model sonnet --output-format stream-json --verbose
    --system-prompt <systemPrompt>
    --tools Bash,Read,Write,Edit,Glob
    --allowedTools Bash(sim:*),Read(./**),Write(./**),Edit(./**),Glob(./**)
    --permission-mode dontAsk --permission-prompts none
    --restricted --safe-mode --strict-mcp-config --disable-slash-commands
    (start)  --session-id <sessionId>
    (resume) --resume <sessionId>
    ```
    - The prompt goes on **stdin**, not as an argument, so the variadic `--allowedTools` cannot swallow it.
    - Lists are single comma-joined arguments.
    - `--verbose` is required with `-p` + `stream-json`.
    - `--restricted` confines the file tools to the cwd and ignores user and project settings.
    - `--safe-mode` turns off CLAUDE.md, skills, plugins, hooks and MCP while keeping OAuth (Max plan) working. Do not use `--bare`, which needs an API key.
  - `learnerEnv(base: NodeJS.ProcessEnv, binDir: string): NodeJS.ProcessEnv`. A copy with `CLAUDECODE` deleted (otherwise the nested launch is refused) and `PATH=<binDir>:<PATH>`. Everything else is kept, including any OAuth variables.
  - `wrapperScript(o: { repo: string; stateDir: string; workDir: string }): string`. A POSIX sh script with values single-quoted:
    `export SIM_STATE_DIR=…; export SIM_WORK_DIR=…; exec npm --prefix <repo> run --silent sim -- "$@"`
    npm sets `INIT_CWD` to the learner's cwd, which `resolveLearnerDir` uses.
  - `transcript.ts`:
    - `checkInit(event: unknown): string[]`. It takes the first `{type:"system", subtype:"init"}` event and returns problems (empty = ok):
      - `tools` ⊄ `{Bash, Read, Write, Edit, Glob}`;
      - `mcp_servers` non-empty;
      - `model` not containing `sonnet`;
      - `cwd` inside the repo.
      Verify these field names against a real init line in Step 4 and adjust them there.
    - `scanTranscript(lines: string[], workDir: string): { toolCalls: number; violations: { tool: string; input: string; reason: string }[]; denied: number }`. It reads `assistant` `tool_use` blocks:
      - Bash whose `command` does not match `/^sim(\s|$)/`, or which contains any of `;`, `&&`, `|`, `` ` ``, `$(` → violation;
      - Read / Write / Edit / Glob with a path not inside `workDir` → violation;
      - `tool_result` with `is_error` and a permission-denied text → `denied++`.
  - `run-learner.ts` CLI:
    - `npm run sim:learner -- start --run <runId> --persona <id> [--work-root <dir>] [--timeout-min 120]`
    - `npm run sim:learner -- resume --run <runId> --persona <id> --hint <text>`
  - Layout of `sim-runs/<runId>/<persona>/`:
    - `session.json` `{ sessionId, persona, workDir, model: "sonnet", startedAt }`
    - `bin/sim`
    - `transcript.jsonl` (stdout appended verbatim)
    - `stderr.log`
    - `status.json`
    - `mentor.jsonl` `{ ts, itemId, question, hint }` (one line per `resume`)
    - `work/` (a copy of the work folder, refreshed after every start and resume)
    - plus the CLI's own `state.json`, `submissions.jsonl` and `commands.jsonl`
  - The work folder defaults to `<os.tmpdir()>/codeship-sim/<runId>/<persona>`. Abort when it resolves inside the repo. `start` refuses when it is not empty.
  - `status.json`: `{ state: "finished" | "waiting_mentor" | "stopped" | "timeout" | "isolation_failed" | "error"; exitCode: number | null; mentorQuestion?: string; itemId?: string; toolCalls; violations; denied }`.
    - `finished`: every assignment in `loadSimContent().course` has a record with `score === maxScore`.
    - `waiting_mentor`: `work/notes.md` has more `- メンターに聞く:` lines than `mentor.jsonl` has lines. The last one is `mentorQuestion`, and the nearest `## ` heading above it is `itemId`.
    - `timeout`: the wall clock passed `--timeout-min` (SIGTERM, then SIGKILL after 10 s).
    - `isolation_failed`: `checkInit` found problems. Kill the child as soon as the init line arrives.
  - `resume` appends `{ts, itemId, question, hint}` to `mentor.jsonl` before launching. It refuses unless `status.state === "waiting_mentor"`.
- [ ] **Step 1: Write the failing tests** (pure parts only).
  - `buildClaudeArgs` includes `--model`,`sonnet` and `--output-format`,`stream-json`,`--verbose`. It has `--session-id` on start and `--resume` on resume. It never contains the kickoff text.
  - `learnerEnv` drops `CLAUDECODE` and puts `binDir` first in `PATH`.
  - `wrapperScript` quotes a path containing a space or `'` safely. Check it with `sh -n` through `execFileSync`.
  - `checkInit`: an event with tools `["Bash","Read","Task"]` → one problem naming `Task`, and `mcp_servers: [{name:"x"}]` → a problem.
  - `scanTranscript`:
    - `sim course` → no violation;
    - `cat /home/user/codeship/x` → violation;
    - `sim course && cat x` → violation;
    - Read `<workDir>/notes.md` → ok;
    - Read `/etc/passwd` → violation.
  - The status helper: notes with two `メンターに聞く` lines and one mentor record → `waiting_mentor` with the second question and its `## ` heading.
- [ ] **Step 2:** Run `npx vitest run tests/unit/sim/learner.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. `run-learner.ts` spawns `claude` with `cwd: workDir`, `env: learnerEnv(...)`, writes the prompt to stdin and ends it, and appends stdout line by line to `transcript.jsonl`.
- [ ] **Step 4: Isolation smoke (manual, one short run).**
  - Run `claude --help` again and confirm every flag in `buildClaudeArgs` still exists.
  - Temporarily start with `--timeout-min 3 --persona literal`, then check:
    - the init line passes `checkInit` (fix the field names if needed);
    - the transcript shows `sim course` running;
    - the subprocess cannot read the repo: run `printf 'cat /home/user/codeship/package.json を Read で読んで' | claude <same args>` from a scratch work folder, and the result must be a denial.
  - Record the commands and their outcomes in the task report. If a flag behaves differently from this plan (for example, `--restricted` blocks `Bash` despite `--tools`), change `buildClaudeArgs` and its test, and say so in the report.
- [ ] **Step 5:** Run `npx vitest run && npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit.** `feat(sim): 学習者を切り離した claude -p で動かすスクリプト`

---

### Task 9: Summary and supervisor prompt

**Files:**
- Create: `scripts/sim/summary.ts`, `scripts/sim/prompts/summary-template.md`, `scripts/sim/prompts/supervisor.md`
- Test: `tests/unit/sim/summary.test.ts`
- Modify: `package.json` (`"sim:summary": "tsx scripts/sim/summary.ts"`)

**Interfaces:**
- Consumes: `readJsonl`, `SubmissionRecord`, `status.json`, `mentor.jsonl`, `loadSimContent`.
- Produces:
  - `interface PersonaStats { persona: string; state: string; perAssignment: { id: string; attempts: number; fullAt: number | null; within5: boolean }[]; mentorByDay: Record<number, number>; offSyllabusSubmissions: number; violations: number }`
  - `collectStats(runDir: string, content: SimContent): PersonaStats[]`. It covers every persona subfolder that has a `session.json`. The assignment list comes from `content.course`, never a fixed 8. `fullAt` = the first `attempt` with `score === maxScore`. A mentor's day = the course day of its `itemId`.
  - `renderSummary(stats: PersonaStats[], runId: string, mistakeStats: string): string`. It fills `summary-template.md`'s placeholders `{{runId}}`, `{{bar1}}`, `{{bar3}}`, `{{table}}`, `{{offSyllabus}}`, `{{violations}}` and `{{mistakeStats}}`.
  - `npm run sim:summary -- <runId>`:
    - runs `npm run --silent mistakes:stats` for `{{mistakeStats}}`;
    - writes `sim-runs/<runId>/summary.md`, refusing to overwrite without `--force`.
- `summary-template.md` sections, in order:
  1. 合格の基準（§5）:
     - bar 1 (all personas, all assignments full within 5 submissions), computed;
     - bar 2 (教材に無い知識が要った問題 0件), for the supervisor to fill;
     - bar 3 (自力で抜けられなかった詰まり ≤ 1 per course day), computed from `mentorByDay`;
     - bar 4 (採点のうそ 0件), for the supervisor to fill;
     - bar 5 (this round was a full rerun from day 0 after the last fix: yes/no), for the supervisor to fill.
  2. ペルソナごとの表 (assignment × attempts / full at).
  3. 教材に無い書き方の印 (count + the supervisor's verdicts).
  4. 道具のルール違反.
  5. 問題の数 (by kind: 解説 / 課題文 / 採点 / 画面 / 道具).
  6. 直したもの.
  7. 保存庫に足した件数.
  8. `mistakes:stats`.
- `supervisor.md` is a prompt the main session gives to an Opus subagent, with `{{runId}}` and `{{runDir}}` filled in. It defines two modes.
  - **メンター役 (mentor):**
    - Input: the persona, `mentorQuestion`, `itemId`, and the last ~40 transcript events.
    - Output: one hint in plain Japanese that points to a section of the lesson, without answer code (at most one code fragment of ≤ 10 characters).
    - The main session passes it to `sim:learner resume --hint`.
  - **洗い出し (review):**
    - Inputs: each persona's `transcript.jsonl` (the evidence, rather than the learner's own notes), `work/notes.md`, `submissions.jsonl` (with `offSyllabus`), `commands.jsonl`, `mentor.jsonl`, `status.json`, `summary.md`, and `docs/superpowers/notes/2026-12-04-grader-blind-spots.md` (known; report only if still reproducible after plan 3).
    - Output: write `sim-runs/<runId>/findings.md`. Each finding has:
      - 種類 (解説 / 課題文 / 採点 / 画面 / 道具);
      - 根拠 (a quote plus `transcript.jsonl` line number);
      - 重さ (自力で抜けた / メンターで抜けた / 抜けられなかった);
      - 直し方の案.
    - Then:
      - judge every off-syllabus flag as either 教材の穴 (counts against bar 2) or 学習者のルール違反 (rerun and fix the persona);
      - judge suspected grading lies by how the submission looks in Chromium, not by the grader;
      - write bank candidates to `sim-runs/<runId>/bank-candidates.yaml` in the bank's entry shape, plus `origin: sim` and `persona: <id>`. Labels come from the Chromium appearance and are never copied from the grader. Candidates that later fail `mistakes:verify` are grading-lie candidates;
      - fill the supervisor-only sections of `summary.md`.
    - Rules: do not edit `content/`, `src/` or `tests/`. Fixes go back to the main session, which runs them through SDD.
- [ ] **Step 1: Write the failing tests.** Build a temp run dir by hand with two personas.
  - Persona A reaches full marks on attempt 3 for every fixture assignment. Persona B needs 6 attempts on one assignment and has 2 mentor records on day 1.
  - `collectStats` → A `within5` all true, and B shows `within5` false on that assignment and `mentorByDay[1] === 2`.
  - `renderSummary` contains `{{` nowhere and states that bar 1 and bar 3 are not met.
  - Adding a day-9 fixture assignment adds a row with no code change.
  - `supervisor.md` contains `メンター役`, `洗い出し`, `transcript.jsonl`, `origin: sim` and `grader-blind-spots`.
- [ ] **Step 2:** Run `npx vitest run tests/unit/sim/summary.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `summary.ts`, the template and the supervisor prompt.
- [ ] **Step 4:** Run `npx vitest run && npm run typecheck && npm run lint && npm run content:check`. Expected: all PASS.
- [ ] **Step 5: Commit.** `feat(sim): summary.md のひな形と監督の指示`

---

## How the main session will run a round (for reference, not a task)

1. `npm run sim:learner -- start --run r1 --persona <p>` for each persona, in the background.
2. On `waiting_mentor`: start the supervisor in mentor mode, then run `npm run sim:learner -- resume … --hint "<hint>"`.
3. When all personas have stopped: `npm run sim:summary -- r1`, then start the supervisor in review mode.
4. Send the fixes through SDD, then rerun from day 0.

## Later extension (dev phase; not built in this plan)

The commands already read whatever is in `content/`, so weeks 2–3 of the basics only need content. The dev phase (spec §8: 企画 → 要件定義 → 設計 → タスク分解 → 実装 → 振り返り) plugs into these seams:
- **`phase <id>`:** a new entry in the `app.ts` command table that shows a phase's instructions and its review criteria. It is loaded from a future `content/phases/` loader, which `loadSimContent` would add to `SimContent` and `buildCourse` would order.
- **`artifact submit <phaseId> <file>`:** submits a phase artifact (plan, requirements, design) to the phase review. It is logged to `artifacts.jsonl` next to `submissions.jsonl` in the same persona folder.
- **`project run <dir>`:** runs a multi-file project. This is a new sibling of `runForSim` in `scripts/sim/browser.ts` that takes a file map instead of `TryFiles`. `run` and `submit` stay as they are.
- **The hint channel:** today it is `- メンターに聞く:` in `notes.md` → `status.waiting_mentor` → `sim:learner resume --hint` → `mentor.jsonl`. The dev phase's hint-only AI replaces the supervisor's mentor mode as the hint source, using the same files and the same resume path.
- The syllabus (`buildSyllabus`) keeps working for new weeks. In the dev phase it extends to "constructs seen in lessons and earlier phases".
