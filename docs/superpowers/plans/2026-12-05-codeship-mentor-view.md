# メンター画面（進捗と採点結果）（計画15） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** メンター（Yuki）が、学習者ごとに進捗・採点結果・提出したコードと考察・つまずき記録を見られるようにする（親設計 §5「メンター画面」、§6.4 R2。Yuki の手の確かめで「メンターで入っても参加者の進捗が見られない」と言われたので、今夜のリリースに入れる）。

**Architecture:** 読むだけのサーバーコンポーネント2枚。DB・RLS は変えない（`submissions`・`stumbles`・`profiles` は、`is_mentor()` で全員分を読めるポリシーがすでにある）。表示は学習者の画面の部品（`ResultView`・`scoreLabel`・`progressLabel`・`dayHeading`・`buildCourse`・`summarizeProgress`・`dateTimeInTokyo`）を使い回す。

**Tech Stack:** Next.js 16 App Router（`src/app` を触る前に `node_modules/next/dist/docs/` の関係するページを読む）、React 19、Tailwind v4、Supabase、Vitest、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-03-codeship-design.md`（§5「メンター画面: 学習者の進捗と、AIの採点結果を見られる」、§6.1 権限、§6.2 画面の下書き）。

## Global Constraints
- DB・SQL・RLS を変えない。Yuki が手で実行する作業なし。¥0。新しい npm 依存なし。
- `SUPABASE_SECRET_KEY`（service role）は使わない。ログイン中のメンター自身のセッション（`createSupabaseServerClient`）で読む。RLS がメンターに全員分を見せる。
- どのページも最初に `requireMentor()`（学習者が開くと 404）。
- 学習者の書いたコード・考察は、文字として出す（`dangerouslySetInnerHTML` や iframe で動かさない）。
- 画面の文はやさしい日本語（です・ます）。スマホ幅（360px）で横にはみ出さない。
- 確かめ: `npm run typecheck`、`npm run lint`、`npx vitest run`、`npx playwright test --trace off`（`playwright install` はしない）。ビルドは node_modules がリンクなので scratch のコピーで `npm run build`。

## Review Focus
1. 学習者（role learner）が `/mentor` や `/mentor/learners/<id>` を開くと 404 になる（中身を出さない）。
2. メンター自身（role mentor）は学習者の一覧に出さない。提出が0の学習者も一覧に出る。
3. 存在しない id・形のおかしい id で `/mentor/learners/<id>` を開くと 404（500 にしない）。
4. 学習者のコードに `<script>` や `</textarea>` があっても、そのまま文字で出る（動かない・画面が崩れない）。
5. 考察が「保留」（status partial / judgment pending）の提出が、一覧で見分けられる。

---

### Task 1: メンター画面（一覧・学習者ごと）とメニュー

**Files:**
- Create: `src/app/mentor/page.tsx`（学習者の一覧）、`src/app/mentor/learners/[id]/page.tsx`（学習者ごと）、`src/lib/mentor.ts`（読み出しと集計の関数）、`tests/unit/mentor.test.ts`
- Modify: `src/app/_components/nav.tsx`（メンターの欄に「進捗」→ `/mentor` を「招待」の前に足す）、`src/app/mentor/invite/page.tsx`（ほかのページと同じく `<Nav>` を出す）

**Interfaces:**
- `src/lib/mentor.ts`:
  - `summarizeLearner(assignments: Assignment[], rows: SubmissionSummaryRow[], stumbleCount: number): { submitted: number; total: number; lastSubmittedAt: string | null; pendingCount: number; stumbleCount: number }` — `submitted` は1回以上提出した課題の数、`pendingCount` は最新の提出が `partial` の課題の数。純粋関数（テストする）。
  - `isUuid(s: string): boolean`（id の形の確かめ。形がちがえば 404）。

- [ ] **Step 1: テストを書く** `tests/unit/mentor.test.ts`: `summarizeLearner` — 提出0（submitted 0、lastSubmittedAt null）／同じ課題に2回（submitted 1、lastSubmittedAt は新しい方）／最新が partial の課題だけ pendingCount に数える（古い partial のあと graded なら数えない）。`isUuid` — 正しい uuid は true、`"abc"`・`"../x"`・空は false。
- [ ] **Step 2: FAIL を確かめる** `npx vitest run tests/unit/mentor.test.ts`
- [ ] **Step 3: `src/lib/mentor.ts` を書く。** PASS。
- [ ] **Step 4: `/mentor`（一覧）。** `requireMentor()`。`profiles` から `role = 'learner'` を `created_at` 順で読む（`display_name`・`start_date`・`target_end_date`・`phase`）。`submissions`（`user_id, assignment_id, score, max_score, status, created_at`）と `stumbles`（`user_id`）を全員分読み、学習者ごとに `summarizeLearner`。表（スマホでは縦に並ぶ形でよい）: 名前（`/mentor/learners/<id>` へのリンク）・提出した課題「N / 全M問」・最後の提出（`dateTimeInTokyo`、無ければ「まだ」）・考察の保留「N問」・つまずき「N件」・期（基礎期／開発期）。学習者が0人なら「まだ学習者がいません。［招待］からリンクを作ってください」。`export const dynamic = "force-dynamic"`、metadata title `進捗 | codeship`。
- [ ] **Step 5: `/mentor/learners/[id]`（学習者ごと）。** `requireMentor()`、`isUuid` でなければ `notFound()`、`profiles` に無い・role が learner でなければ `notFound()`。上に名前・開始日・目標の終了日・「一覧へ戻る」。
  - 「課題」: `buildCourse` の日ごとの並び（解説は出さず課題だけ）で、課題ごとに `progressLabel`（提出回数つき）。課題ごとに `<details>`（閉じた形）で、その課題の提出を新しい順に: 日時・`scoreLabel`・`ResultView`（保存された judgments）・考察（`reflection`、`whitespace-pre-wrap` の文字）・コード（HTML / CSS / JS のうち空でないものを、見出しつきの `<pre><code>`、横は `overflow-x-auto`）。提出は1課題につき新しい順で最大20回。
  - 「つまずき記録」: `stumbles` を `occurred_on` の新しい順に、タイトル・日付・解決したか・4つの欄（読むだけ。`StumbleItem` は編集ボタンがあるので使わず、同じ見出しの文で出す）。
- [ ] **Step 6: メニューと招待ページ。** Nav のメンターの欄を「進捗」「招待」に。招待ページにも `<Nav profile={profile} />` を出す（`requireMentor()` の返り値を使う）。
- [ ] **Step 7: ブラウザのテスト。** 既存の `tests/browser/smoke.spec.ts` の作り（ログインなしで動く範囲）に合わせ、ログインしていないとき `/mentor` がログインへ送られることだけ足す（ログインが要る中身は unit で見る）。ページ部品のテストは、`tests/unit/result-view.test.tsx` の形で、学習者のコードに `<script>alert(1)</script>` があっても文字として出ることを、コードを出す小さな部品（`CodeShown` など、`src/app/mentor/learners/[id]/` に置く）で確かめる。
- [ ] **Step 8: 確かめのコマンドを全部通す**（ビルドを含む）。
- [ ] **Step 9: コミット** `feat: メンター画面（学習者の進捗・採点結果・コードと考察・つまずき）（計画15）`（末尾に2行の trailer）。
