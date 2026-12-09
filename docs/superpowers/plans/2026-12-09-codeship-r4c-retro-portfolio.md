# R4c 振り返り・ポートフォリオ・今日やること・終了日の延長 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the development period of R4 with four features: the retro phase, the portfolio with Markdown export, the development-period "today" task, and extending the target end date from home.

**Architecture:**
- These features build on R4a: its migration already has `retro` in the phase checks, `profiles.development_started_at`, `extend_target_date()` and `target_date_changes`.
- Each feature is a server-loaded page or section with pure helpers that unit tests cover.
- The DB does not change.

**Tech Stack:** Next.js 16.5 App Router (read `node_modules/next/dist/docs/` first), Supabase with RLS, Vitest, zod, YAML content.

**Spec:** `docs/superpowers/specs/2026-12-09-r4-implementation-design.md`, sections 振り返り, ポートフォリオ and そのほか.

## Global Constraints
- Copy is Japanese and fits a beginner; it uses the same tone as the existing screens.
- No new migration. Use only what `supabase/migrations/20261210000000_r4_implementation.sql` provides.
- `GROQ_API_KEY` and `SUPABASE_SECRET_KEY` are server-only.
- No new npm dependencies.
- The phase order is 企画 → 要件定義 → 設計 → タスク分解 → 実装 → 振り返り.
- The learner can write the retro only after saving the project at least once, meaning at least one `project_versions` row exists.
- The today row comes from the タスク分解 table `| 日 | やること | できたと分かること |`. Day 1 is the JST date of `profiles.development_started_at`. If the table can't be read, or the day is out of range, show a link 「タスク分解を開く」.
- Map the `extend_target_date` errors (SQLSTATE 22023, English) to Japanese. The learner never sees English.
- The portfolio's 就活 guide shows only when `profiles.purpose = 'job_hunting'`.

## Review Focus
1. A learner who has no tasks artifact, or whose table is malformed (extra spaces, full-width `｜`, a missing header), still sees a useful home with no crash.
2. Days before day 1 or after the last row, and the JST date boundary at 00:00 JST.
3. A retro attempted before any saved version is refused on the server, not only hidden in the UI.
4. Markdown export of text that contains `|`, a backtick, `#` or a newline in a cell stays valid Markdown. The file name is safe.
5. Extending to a past date, the same date, or an empty reason shows a Japanese message, and the button comes back.

---

### Task 1: 振り返りフェーズ
**Files:**
- Create `content/phases/retro.yaml`.
- Modify `src/lib/content/phase.ts` (add `retro` to the ids), `src/lib/development.ts` (status and next step), `src/app/development/[phase]/page.tsx` and its actions (gating), and `scripts/check-content.ts` if needed.
- Modify `src/app/development-home.tsx`, but ONLY the "after implementation" branch: add a link to 振り返り. Do not restructure the component, because Task 3 also edits it.
- Add tests.

**Interfaces:**
- Produces `PHASE_IDS` including `"retro"`.
- The pre-implementation phases (the 4 phases `nextPhase` walks through) stay plan, requirements, design and tasks. Export `PRE_IMPLEMENTATION_PHASES` for that.
- Produces `canWriteRetro(supabase, userId): Promise<boolean>`.

**Steps:**
- [ ] `retro.yaml`:
  - The criteria from the spec: 作ったもの／作らなかったもの; つまずきと乗り越え方（1つ以上）; AI の使い方（codeship の外も）; 自分の言葉で構成を説明.
  - A template with those headings.
  - The same shape as `tasks.yaml`.
  - It passes `content:check`. The AI review uses the existing R3 pipeline unchanged.
- [ ] Gating: the save and review actions for `retro` return 「振り返りは、プロジェクトを一度「保存（版にする）」してから書けます」 when there is no version. The page shows the same text and a link to `/development/project`.
- [ ] Tests:
  - `nextPhase` never returns `retro`.
  - The retro actions refuse when there is no version.
  - `phaseStatuses` handles `retro`.
  - Existing development tests still pass.
- [ ] Commit.

### Task 2: ポートフォリオ
**Files:**
- Create `src/app/portfolio/page.tsx`, `src/lib/portfolio.ts` (pure: data → view model and Markdown) and `src/app/portfolio/export-button.tsx`.
- Add a link from the development home. Put it as a separate line in `src/app/page.tsx`, not inside `development-home.tsx`.
- Add tests in `tests/unit/portfolio.test.ts`.

**Interfaces:**
- Produces `buildPortfolioMarkdown(p: PortfolioData): string`.
- Produces `portfolioFileName(now: Date): string`, which returns `codeship-portfolio-YYYYMMDD.md` (JST).

**Steps:**
- [ ] One screen shows:
  - the latest artifact of plan, requirements, design, tasks and retro (or 「まだ書いていません」);
  - the stumble records;
  - the basics score history (reuse what `src/lib/progress.ts` exposes);
  - the public URL, if the project is published;
  - the version count and the period (first to last version date, JST).
- [ ] When `purpose = 'job_hunting'`, show a short guide at the top: what to tell interviewers (課題→工夫→結果, 数字, AI の使い方を正直に).
- [ ] The 「Markdown で書き出す」 button downloads via a Blob on the client. Its hint text: 「PDF にしたいときは、ブラウザの印刷から『PDF に保存』を選びます」.
- [ ] Add a print stylesheet so the page prints cleanly (hide the navigation).
- [ ] Tests for Markdown escaping (Review Focus 4), empty sections, and the file name.
- [ ] Commit.

### Task 3: 今日やること（開発期）と終了日を延ばす
**Files:**
- Create `src/lib/development-today.ts` (pure), `src/app/development-today.tsx`, `src/app/target-date/actions.ts` and `src/app/target-date/extend-form.tsx`.
- Modify `src/app/page.tsx`: render the two new sections for development-period learners.
- Modify `src/app/development-home.tsx` minimally, or not at all.
- Add tests.

**Interfaces:**
- Produces `parseTaskTable(md: string): { day: number; todo: string; done: string }[] | null`.
- Produces `developmentDay(startedAt: string, now: Date): number`, where day 1 is the JST start date.
- Produces `todayRow(rows, day)`.
- Produces `extendTargetDate(input: { newDate: string; reason: string }): Promise<{ ok: true; targetEndDate: string } | { ok: false; message: string }>`.

**Steps:**
- [ ] Parse the table:
  - Tolerate full-width `｜`, surrounding spaces, `1日目` and `Day 1` in the 日 column, and alignment rows.
  - Return null when the header is not found.
  - The home shows 今日（N日目）: やること / できたと分かること, or the fallback link.
- [ ] Extend form:
  - Inputs: a date and a reason (required, 200 characters or fewer, using an existing limit constant if one fits, otherwise add `TARGET_DATE_REASON_MAX = 200` to `src/config/limits.ts`).
  - Calls the `extend_target_date` RPC.
  - Maps its English errors to Japanese.
  - The button is disabled while sending and always comes back.
  - After success, show the history (the last 5 rows from `target_date_changes`, with the dates in JST).
- [ ] Tests:
  - the table variants and malformed input;
  - the JST day boundary;
  - the error mapping;
  - an action test with a mocked Supabase client.
- [ ] Commit.
