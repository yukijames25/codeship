# 計画2a: 解説ページと0〜6日目の教材 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a learner who knows nothing about programming read in-app lessons from day 0 and solve the week-1 assignments without asking anyone.

**Architecture:**
- Lessons are Markdown files with YAML front matter under `content/lessons/`. They are loaded and validated the same way as assignments.
- Code blocks tagged `try-*` render as small editable editors that run with the existing `runInIframe`.
- Lessons and assignments are merged into one ordered "course" by `(day, order)`.
- Read status (✓) lives in localStorage, keyed by user id and lesson id. No DB change.

**Tech Stack:** Next.js 16 App Router (read `node_modules/next/dist/docs/` before Next-specific code), React 19, TypeScript, Tailwind v4, zod 4, `yaml`, react-markdown, CodeMirror (`@uiw/react-codemirror`), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-week1-lessons-design.md`. Its §8 holds the binding rulings. The parent spec is `docs/superpowers/specs/2026-12-03-codeship-design.md`.

## Global Constraints

- Running cost is ¥0. Do not change the DB schema and do not add SQL that Yuki must run (spec §3).
- The iframe sandbox stays `allow-scripts` only, never `allow-same-origin`. Reuse `runInIframe` from `src/lib/runner/run-in-iframe.ts`.
- Lesson "try" examples are never saved and never touch drafts or submissions (spec §2 anti-goal).
- Markdown must not render raw HTML. Use react-markdown without `rehype-raw`, as the assignment page does. Lessons show tags such as `<h1>` as text.
- Lesson and assignment ids follow `^[a-z0-9][a-z0-9-]*$`, and the file name must equal the id.
- Do not rename existing assignment ids (`html-01-heading`, `css-01-color`, `js-01-loop`). Criterion ids and points may change.
- Copy rules for all learner-facing text:
  - Plain Japanese, です・ます. Short sentences. Use analogies. No furigana.
  - Rephrase every term in everyday words the first time it appears.
  - A lesson page is about 2,000 characters. `content:check` warns (does not fail) above 4,000 characters of body.
  - Lesson examples must not be the answer to an assignment. Use a different subject.
- The localStorage key includes the user id: `codeship:lesson-read:<userId>:<lessonId>`. Wrap every access in try/catch.
- Never put real emails, keys or passwords in files.

## Review Focus

1. localStorage throws (private mode, blocked storage). Lesson, list and home pages still render. ✓ is simply absent, and "読んだ" does not crash. Test: Task 2.
2. Two try examples run at the same time on one page. Each shows only its own output, and stopping or re-running one does not affect the other. Test: Task 3 browser test.
3. Lesson Markdown contains literal `<h1>` / `<script>` text. It is shown as text, and nothing executes in the parent page. Test: Task 3.
4. An assignment whose `write_in` is `css` opens the CSS tab first, and the restored draft content still appears in all three tabs. Test: Task 5.
5. Each assignment's reference solution scores full points on the program checks. Only `ai` criteria may be pending. This proves that every assignment can be solved as written. Test: Task 6 (harness) plus each content task (fixtures).

---

### Task 1: Lesson files, assignment fields, content check

**Files:**
- Create:
  - `src/lib/content/lesson.ts` (schema + loader)
  - `src/lib/content/try-block.ts`
  - `content/lessons/day1-html.md`, `content/lessons/day3-css.md`, `content/lessons/day6-loop.md`. These are short placeholder lessons; Tasks 7–10 replace their bodies.
- Modify:
  - `src/lib/content/schema.ts` (add `write_in`, `lesson`)
  - `src/lib/content/load.ts` (export the cross-check)
  - `scripts/check-content.ts`
  - The 3 existing assignment YAMLs (add `write_in`, `lesson`)
- Test: `tests/unit/content/lesson.test.ts`, `tests/unit/content/try-block.test.ts`, extend `tests/unit/content/schema.test.ts`.

**Interfaces:**
- Produces:
```ts
// schema.ts — Assignment gains:
writeIn: FileKind;      // YAML: write_in
lesson: string;         // lesson id
// lesson.ts
export interface Lesson { id: string; title: string; day: number; order: number; summary: string; body: string; }
export class LessonFileError extends Error { filePath: string }
export function loadAllLessons(dir?: string): Lesson[];           // sorted by day, order
export function getLesson(id: string): Lesson | null;             // production cache like getAssignment
export function checkLessonRefs(assignments: Assignment[], lessons: Lesson[]): string[]; // error messages, [] = ok
export function lessonLengthWarnings(lessons: Lesson[], max?: number /* 4000 */): string[];
// try-block.ts
export type TryLang = "try" | "try-html" | "try-css" | "try-js";
export interface TryFiles { html: string; css: string; js: string }
export function isTryLang(lang: string | undefined): lang is TryLang;
export function parseTryBlock(lang: TryLang, source: string): TryFiles; // throws Error with Japanese message on bad sections
```
- Front matter is delimited by the first `---` line pair and parsed with `yaml`. Fields: `id`, `title`, `day` (int ≥ 0), `order` (int ≥ 0), `summary` (non-empty). Validate with `.strict()` zod.
- `try-html` / `try-css` / `try-js`: the whole source goes into that one file.
- `try` uses section lines `--- html`, `--- css`, `--- js`, each at most once, and no text before the first section.
- `loadAllLessons` also runs `parseTryBlock` on every try fence in the body. It rejects duplicate ids, id ≠ file name, and invalid try blocks, giving `LessonFileError` with the file path.
- `scripts/check-content.ts` prints counts for both assignments and lessons. It fails (exit 1) on any loader error or a non-empty `checkLessonRefs`, and prints `lessonLengthWarnings` as warnings.

- [ ] **Step 1: Write failing tests.**
  - `parseTryBlock("try", "--- html\n<p>a</p>\n--- js\nconsole.log(1)")` → `{html:"<p>a</p>", css:"", js:"console.log(1)"}`.
  - `try` with text before the first section throws `/区切り/`.
  - A duplicated `--- js` throws.
  - `parseTryBlock("try-css", "p{color:red}")` → css only.
  - The lesson loader with fixtures in `tests/unit/content/fixtures/lessons-*`: valid → sorted; missing `summary` → error naming the file; id ≠ filename → error; broken try block → error.
  - `checkLessonRefs` with an assignment whose `lesson: "nope"` → one message containing `nope`.
  - Schema: an assignment missing `write_in` fails, `write_in: "py"` fails, and a valid one maps to `writeIn`.
- [ ] **Step 2:** Run `npx vitest run tests/unit/content` → FAIL.
- [ ] **Step 3:** Implement. Update the 3 existing YAMLs:
  - `html-01-heading` → `write_in: html`, `lesson: day1-html`
  - `css-01-color` → `write_in: css`, `lesson: day3-css`
  - `js-01-loop` → `write_in: js`, `lesson: day6-loop`
  - Create the 3 placeholder lessons with valid front matter, using the same days as those assignments and `order: 0`.
- [ ] **Step 4:** Run `npx vitest run` (all pass), `npm run content:check` (exit 0), and `npx tsc --noEmit`.
- [ ] **Step 5:** Commit `feat: 解説ファイルと課題の書く場所・解説の指定`.

### Task 2: Course order and read status

**Files:**
- Create: `src/lib/course.ts`, `src/lib/lesson-read.ts`
- Test: `tests/unit/course.test.ts`, `tests/unit/lesson-read.test.ts`

**Interfaces:**
- Consumes: `Lesson` and `Assignment` from Task 1.
- Produces:
```ts
// course.ts
export type CourseItem = { kind: "lesson"; lesson: Lesson } | { kind: "assignment"; assignment: Assignment };
export interface CourseDay { day: number; items: CourseItem[] }
export function buildCourse(assignments: Assignment[], lessons: Lesson[]): CourseDay[];
export function nextAfterLesson(course: CourseDay[], lessonId: string):
  { kind: "lesson" | "assignment"; id: string; title: string } | null;
// lesson-read.ts (browser-only helpers; safe to import from client components)
export function lessonReadKey(userId: string, lessonId: string): string; // "codeship:lesson-read:<userId>:<lessonId>"
export function isLessonRead(storage: Storage | null, userId: string, lessonId: string): boolean;
export function markLessonRead(storage: Storage | null, userId: string, lessonId: string): boolean; // false if storage failed
export function useLessonRead(userId: string, lessonId: string): { read: boolean; markRead: () => void };
```
- Ordering inside a day: ascending `order`. On a tie, lessons come before assignments, then id. Days are ascending.
- `nextAfterLesson` returns the next item in the flattened course after that lesson, or null if it is the last item.
- `useLessonRead`:
  - Reads after mount. The server render and first paint show "unread", to avoid a hydration mismatch.
  - Reads `window.localStorage` inside try/catch. Any throw counts as unread.
  - `markRead` updates state even if the write fails.

- [ ] **Step 1: Write failing tests.**
  - `buildCourse` with lesson(day5, order1), assignment(day5, order2), assignment(day5, order3), lesson(day5, order4), assignment(day5, order5), and lesson(day0, order1) → day 0 first, then day 5 in exactly that order.
  - The tie at the same order puts the lesson first.
  - `nextAfterLesson` across a day boundary returns the first item of the next day. On the last item it returns null.
  - `lessonReadKey("u1","day0-intro") === "codeship:lesson-read:u1:day0-intro"`.
  - With a fake Storage whose `getItem`/`setItem` throw: `isLessonRead` → false and `markLessonRead` → false, with no throw.
  - With `null` storage → false.
  - After a successful mark, `isLessonRead` → true for the same user and false for another user id.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `feat: 解説と課題の並び順・読んだ記録`.

### Task 3: Lesson Markdown with runnable examples

**Files:**
- Create:
  - `src/app/lessons/_components/lesson-markdown.tsx` (server-safe; maps code fences)
  - `src/app/lessons/_components/try-example.tsx` (client)
- Test:
  - `tests/unit/lesson-markdown.test.tsx` (`react-dom/server` `renderToStaticMarkup`)
  - `tests/browser/try-example.spec.ts`. Follow the existing harness pattern in `tests/browser/runner.spec.ts` for mounting client code. If mounting a React component there is impractical, test the `runTryExample` helper below in the browser instead.

**Interfaces:**
- Consumes: `parseTryBlock`, `isTryLang`, `TryFiles` (Task 1); `runInIframe` (existing); `CodeEditor` from `src/app/assignments/[id]/code-editor.tsx`. Move it to `src/app/_components/code-editor.tsx` and update the import in `workspace.tsx` if a shared location is cleaner. The implementer decides.
- Produces:
```ts
export function LessonMarkdown({ body }: { body: string }): JSX.Element;
export function TryExample({ initial }: { initial: TryFiles }): JSX.Element; // "use client"
```
- How `TryExample` behaves:
  - It shows tabs only for the languages whose initial text is non-empty, and the first of those is active.
  - It has 「動かしてみる」 and 「元に戻す」 buttons.
  - The output area shows console logs and errors, and below them a visible iframe preview of the page when `html` or `css` is non-empty. It is hidden when there is nothing to show.
  - Each instance owns its own run (its own `runInIframe` handle), and re-running stops the previous run of that instance only.
  - Edits stay in component state. Nothing is persisted.
- Non-try code fences render as `<pre><code>` as today. Raw HTML in Markdown is escaped, so there is no `rehype-raw`.

- [ ] **Step 1: Write failing tests.**
  - Unit: `renderToStaticMarkup(<LessonMarkdown body={"```try-js\nconsole.log(1)\n```"} />)` contains the TryExample placeholder marker, for example a `data-try-example` attribute.
  - Unit: the body `"<script>alert(1)</script> と <h1>"` renders as escaped text, with no `<script` element and no `<h1` element.
  - Browser: two examples on one page each print only their own `console.log`. Running the first again does not clear the second's output.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run `npx vitest run` and `npx playwright test tests/browser/try-example.spec.ts --trace off` → PASS. Never run `playwright install`.
- [ ] **Step 5:** Commit `feat: 解説の中で動かせる例`.

### Task 4: Lesson page

**Files:**
- Create:
  - `src/app/lessons/[id]/page.tsx`
  - `src/app/lessons/[id]/read-button.tsx` (client)
- Modify: `next.config.ts`. Add `./content/lessons/**/*` to `outputFileTracingIncludes`, next to the assignments entry.
- Modify: `src/lib/content/lesson.ts`. The default directory uses `path.join(/*turbopackIgnore: true*/ process.cwd(), "content/lessons")`, the same pattern as `load.ts`.
- Test: `tests/unit/lessons-page.test.ts`. Test the pure pieces: the "next" link label and the URL from `nextAfterLesson`.

**Interfaces:**
- Consumes:
  - `getLesson`, `loadAllLessons`, `loadAllAssignments`, `buildCourse`, `nextAfterLesson`, `useLessonRead`, `LessonMarkdown`.
  - `requireUser`, from `src/lib/auth.ts`, which returns `{ userId, profile }`.
  - `Nav`.
- Produces: the route `/lessons/[id]`. It sets `export const dynamic = "force-dynamic"` and requires login. An unknown id gives `notFound()`.
- Page layout:
  - Title, then `「◯日目の解説」` (day 0 shows `「はじめに」`), then the body.
  - At the bottom:
    - The read button. Its label is `「読んだ ✓」`, and when already read it shows `「読みました ✓」`.
    - The link `「次へ: 解説『…』」` or `「次へ: 課題『…』」`. When nothing comes next, link to `/assignments` with `「課題一覧へ」`.
  - The metadata title is `<lesson title> | codeship`.
- `export function nextLinkFor(next: ReturnType<typeof nextAfterLesson>): { href: string; label: string }` in `src/lib/course.ts`, added in this task and tested here.

- [ ] **Step 1: Write failing tests** for `nextLinkFor`:
  - lesson → `{ href: "/lessons/x", label: "次へ: 解説『X』" }`
  - assignment → `/assignments/y`, `次へ: 課題『Y』`
  - null → `{ href: "/assignments", label: "課題一覧へ" }`
- [ ] **Step 2:** FAIL → implement → PASS. Then run `npm run build` with no env vars. It must pass. Also check that `.next/server/app/lessons/[id]/page.js.nft.json` (or the route's nft file) lists the lesson `.md` files.
- [ ] **Step 3:** Commit `feat: 解説ページ`.

### Task 5: Course in list, home and assignment page

**Files:**
- Modify:
  - `src/app/assignments/page.tsx`. Each day lists its lessons and assignments in course order. The lesson row shows `解説` with a ✓ badge when read, from a small client component `lesson-read-badge.tsx`. Day 0 is headed `はじめに`.
  - `src/app/page.tsx`. In 「今日やること」, when the next assignment's lesson is unread, show `まず解説を読もう: 『<lesson title>』` linking to the lesson, followed by the assignment link. This is a client component, because the read state is client-side.
  - `src/app/_components/load-progress.ts`. Also return lessons if convenient.
  - `src/app/assignments/[id]/page.tsx`. Above the editor, show the banner `書く場所: <TAB> タブ（<言語名>）` and the link `わからなくなったら → 解説『<title>』を読み直す`. Language names: html → `HTML`, css → `CSS`, js → `JavaScript`. Pass `initialTab={assignment.writeIn}` to the workspace.
  - `src/app/assignments/[id]/workspace.tsx`. Add the prop `initialTab: EditorLanguage`, used as the initial `useState` value.
- Test:
  - `tests/unit/course.test.ts`: add `writeInLabel`.
  - The existing workspace or unit tests that construct the Workspace.

**Interfaces:**
- Produces:
  - `export function writeInLabel(k: FileKind): string` in `src/lib/course.ts`. It returns `"HTML タブ（HTML）"`, `"CSS タブ（CSS）"` or `"JS タブ（JavaScript）"`.
  - The Workspace prop `initialTab`.

- [ ] **Step 1: Write failing tests.**
  - `writeInLabel("js") === "JS タブ（JavaScript）"`.
  - Rendering Workspace with `initialTab: "css"` makes the CSS tab `aria-selected="true"`, with initial files `{html:"<p>h</p>", css:"p{}", js:"x"}`. Switching to the HTML tab shows `<p>h</p>`. Use the existing testing approach in the repo. If there is no DOM test setup, add the browser test `tests/browser/workspace-tab.spec.ts` only if it is cheap, and otherwise test a pure `initialTabFor` helper.
- [ ] **Step 2:** FAIL → implement → PASS. Run `npx vitest run`, `npx tsc --noEmit`, `npm run lint` and `npm run build`.
- [ ] **Step 3:** Commit `feat: 一覧・ホーム・課題画面に解説と書く場所を出す`.

### Task 6: Reference-solution harness

**Files:**
- Create:
  - `tests/unit/content/solutions.test.ts`
  - `tests/fixtures/solutions/` (one JSON per assignment)
  - `tests/fixtures/solutions/README.md` (one paragraph on the format)

**Interfaces:**
- Consumes: `loadAllAssignments`, plus `gradeSubmission` and `CheckInput` from `src/lib/grading/grade.ts` and `checks.ts`.
- Fixture format: `<assignment-id>.json` = `{ "html": "", "css": "", "js": "", "reflection": "", "run": { "logs": [], "errors": [], "bodyText": "", "timedOut": false } }`. The `run` field is the expected output a correct solution produces in the real runner.
- Test:
  - For every assignment in `content/assignments`, a fixture must exist, and `gradeSubmission` must give no `violated` judgment.
  - Score = points − 0, and `status` is `"partial"` only if the assignment has an `ai` criterion.
- Also, for each `console_equals` criterion, check that the fixture's `run.logs` equals its `lines`. This keeps the fixture honest.

- [ ] **Step 1:** Write the test, then add fixtures for the 3 current assignments → PASS.
- [ ] **Step 2:** Add a browser test `tests/browser/solutions.spec.ts`. For each fixture, run its files through `runInIframe` (same harness as `runner.spec.ts`) and assert that the logs and the trimmed bodyText match the fixture's `run`. This proves that the expected outputs are real.
- [ ] **Step 3:** Commit `test: 各課題の模範解答で満点になることを確かめる`.

### Tasks 7–10: Content

These tasks are shared by all four content tasks.

**Goal and voice:**
- The goal is spec §1: someone who has never programmed reads in order and solves alone.
- Follow the copy rules in Global Constraints.
- Each lesson ends with 1–3 「やってみよう」 prompts that use try blocks.
- Each lesson includes at least one try block.

**Every assignment:**
- `write_in` and `lesson`.
- A statement that says, in this order:
  1. What to make.
  2. Which tab and language to write in, for example 「JS タブに JavaScript で書きます」.
  3. Which grammar to use, with a pointer to the lesson section.
  4. How to check the result: 実行 and where the output appears.
- A `reflection_prompt` answerable in 2–3 sentences.
- Criteria using existing check types (§8-2).
- A starter with a comment guiding where to write, for example `<!-- ここに書きます -->` or `// ここに書きます`, except where the assignment is about writing from scratch.
- A reference solution fixture (Task 6 format) that passes `solutions.test.ts` and `solutions.spec.ts`.

**Run after each content task:**
- `npm run content:check` (no errors; read any warnings and fix them if the page is too long)
- `npx vitest run`
- `npx playwright test tests/browser/solutions.spec.ts --trace off`

**Commit:** `content: <days> の解説と課題`.

### Task 7: Day 0 lessons
- `content/lessons/day0-what-is-programming.md`: title `プログラミングって何？`, day 0, order 1. It covers:
  - Programming is writing instructions for a computer (recipe analogy).
  - A language is the agreed way to write those instructions.
  - A web page is made of HTML (content), CSS (look) and JavaScript (behaviour), with the house analogy: frame / interior / electricity.
  - The browser reads them and draws the page.
  - One try block that shows all three together.
- `content/lessons/day0-how-to-use.md`: title `codeship の使い方と、つまずきやすい点`, day 0, order 2. It covers:
  - The screens: 課題, タブ, 実行, 提出, 考察, 点数 and 暫定, つまずき記録.
  - 全角 vs 半角, with examples such as `（` vs `(`, the full-width space and `；`, and how to switch IME.
  - Typing `{ } ; < > " ' /` on a JIS keyboard.
  - Errors are normal and nothing breaks; how to read one error line.
  - A try block with a deliberate full-width `（` in JS that shows the error, so the learner can fix it.
- No assignments.

### Task 8: Days 1–2
- Replace the body of `day1-html.md`: what HTML is, what a tag is (open/close tags as an analogy), and `<h1>`–`<h3>` and `<p>`. Rewrite `html-01-heading` to match: write_in html, h1 + p, starter comment.
- `day2-list-link.md`: `<ul>/<ol>/<li>`, and `<a href>` (what a URL is, in one sentence). Add the assignment `html-02-list`: a list of 3 or more favourite things (`ul > li`, min 3) plus one link (`a[href]`). write_in html.

### Task 9: Days 3–4
- Replace the body of `day3-css.md`: what CSS is, selector / property / value, `color` and `font-size`, and how CSS connects to HTML (the CSS tab applies to the HTML tab). Rewrite `css-01-color`: write_in css, starter html given.
- `day4-box.md`: the box idea, `margin`, `padding`, `background-color`, and `border`. Add the assignment `css-02-box`: put a background colour and padding on a `<p>`, with the HTML given. Checks: `css_has` background-color on `p` and `css_has` padding on `p`. write_in css.

### Task 10: Days 5–6
- `day5-js-intro.md` (order 1): what JavaScript is, `console.log`, where the output appears (the 実行結果 panel), numbers vs strings, `+ - * /`, and `let` variables.
- Assignments:
  - `js-02-calc` (order 2): `console.log` the result of a calculation, for example the total price of items. Checks: `console_equals` and `js_uses` `VariableDeclaration`.
  - `js-03-variables` (order 3): store a name and an age in variables and print a sentence built with `+`. Checks: `console_equals`, plus `regex` to require `let`.
- `day5-review.md` (order 4): a recap of week 1 and how HTML and CSS work together for the mini project.
- `mini-01-profile` (order 5): the 自己紹介ページ, as ruled in spec §8-4. write_in html.
- Replace the body of `day6-loop.md`: what repetition is, the three parts of `for`, and why loops beat copy-paste. Update `js-01-loop` to the content rules (statement order, starter comment), keeping the id and day 6.

### Task 11: Smoke test update and docs
- `tests/browser/smoke.spec.ts`: after login, open `/lessons/day0-what-is-programming`, click 「動かしてみる」, and expect a preview or output. Then continue the existing js-01-loop flow. Keep it env-gated.
- `docs/setup.md` §9 step 3, the manual fallback: add 「解説『プログラミングって何？』を開いて『動かしてみる』が動くこと」.
- `README.md`: one line saying lessons live in `content/lessons/`.
- Run `npx playwright test --list` (no smoke test without `E2E_BASE_URL`), `npm run lint`, and `npm run build`.
- Commit `test: 通し確認に解説ページを追加`.
