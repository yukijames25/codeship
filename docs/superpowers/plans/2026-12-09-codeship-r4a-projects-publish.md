# R4a プロジェクト・プレビュー・公開 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 学習者が codeship の中で複数ファイルのプロジェクトを書き、プレビューで動かし、版を残し、別ホストの公開 URL で職場の人に見せられるようにする。シフト管理のひな形から始められる。

**Architecture:** DB は R4 全体（R4a〜c）の表を1つの migration で足す（Yuki が流すのを1回にする）。プロジェクトのファイルは `Record<path, text>` の jsonb。プレビューは今の sandbox iframe に、複数ファイルを1つの HTML に組み立てて渡す。公開は同じ Vercel プロジェクトの2つ目のホスト名（`PUBLIC_APP_HOST`）で、`proxy.ts` がホスト名で振り分け、Route Handler が版のファイルをそのままのパスで返す。

**Tech Stack:** Next.js 16 App Router（Server Actions・Route Handlers・`proxy.ts`）、Supabase（RLS）、Vitest + PGlite、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-09-r4-implementation-design.md`

## Global Constraints
- 費用 ¥0。新しい npm 依存なし（CodeMirror など、今あるものだけを使う）。
- `SUPABASE_SECRET_KEY`・`GROQ_API_KEY` はサーバーだけ。iframe は `sandbox="allow-scripts"` だけ。
- 公開ページ（`PUBLIC_APP_HOST`）は Cookie を読まない・付けない。`/p/` は `PUBLIC_APP_HOST` のときだけ返し、それ以外のホストでは 404。公開ホストでは `/p/` 以外を 404。
- 公開 ID は `crypto.randomBytes` から作る 22 文字の base64url（推測できない）。
- ファイルのパス: `^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*\.(html|css|js)$`、フォルダは1段まで（`dir/name.ext`）。`index.html` 必須。1 ファイル 100,000 文字、30 ファイル、合計 500,000 文字。
- DB の変更は新しい migration ファイルだけ。実際の DB には流さない（Yuki が SQL Editor で流す）。
- 画面の文は日本語の やさしい です・ます体。本物のメールアドレスを書かない（`<Yukiのメール>`）。
- Playwright は `--trace off`。`playwright install` はしない。
- コミット・コード・PR にモデル名を書かない。
- `AGENTS.md`: Next.js 16 の書き方は `node_modules/next/dist/docs/` で確かめる。

## Review Focus
1. 公開ホストで、`/p/<ID>/../` や `%2e%2e`、`\`、二重スラッシュなどでほかのプロジェクトや codeship のページに出られない。
2. 非公開にしたプロジェクト・存在しない ID・公開ホスト以外からの `/p/` は、同じ 404（違いで存在が分からない）。
3. 学習者が他人のプロジェクト・版を読めない・書けない。`public_id`・`published_version_id` を自分で書けない。
4. 書きかけの自動保存が、版の保存や公開と重なっても、新しい入力を古い中身で上書きしない。
5. プレビューで、ES モジュール（`import { x } from "./lib/crypto.js"`）と `<link href="style.css">` が解決され、無いファイルは学習者に分かるエラーになる。

---

### Task 1: R4 の migration と DB テスト

**Files:**
- Create: `supabase/migrations/20261210000000_r4_implementation.sql`
- Modify: `tests/db/harness.ts`（R4 を読み込む）、`tests/db/rls.test.ts`（表の一覧）
- Create: `tests/db/r4-rls.test.ts`
- Modify: `docs/setup.md`（§6-3: R4 の SQL を流す手順）

**Interfaces:**
- Produces（表）:
  - `projects`: id uuid pk, user_id → profiles, app_no smallint default 1, name text default '' (≤100), files jsonb not null default '{}', public_id text unique null, published_version_id uuid null → project_versions, created_at, updated_at。unique(user_id, app_no)。
  - `project_versions`: id uuid pk, project_id → projects on delete cascade, user_id → profiles, files jsonb not null, note text default '' (≤200), created_at。
  - `ai_conversations`: id, user_id, project_id null, kind text check in ('hint'), created_at。`ai_messages`: id, conversation_id, user_id, role check in ('user','assistant'), body text (≤20000), rejected boolean default false, model text null, created_at。
  - `target_date_changes`: id, user_id, old_date date null, new_date date not null, reason text default '' (≤500), created_at。
  - `profiles.development_started_at timestamptz null`。
  - `phase_artifacts.phase` と `artifact_reviews.phase` の check に `retro` を足す（drop して作り直す）。
- Produces（権限）:
  - `projects`: 学習者は自分の行を select、insert（列 `user_id, app_no, name, files`）、update（列 `name, files, updated_at`）。`public_id`・`published_version_id` は service role だけが書く。メンターは全行を select。
  - `project_versions`: 学習者は自分のプロジェクトの行を select、insert（列 `project_id, user_id, files, note`。RLS で project の持ち主＝自分を確かめる）。更新・削除なし。
  - `ai_conversations`・`ai_messages`: 学習者は自分の行を select だけ。書くのは service role。メンターは全行を select。
  - `target_date_changes`: select だけ（自分・メンター）。書くのは関数 `extend_target_date(new_date date, reason text)`（security definer。今の `target_end_date` より後の日付だけ受け付け、履歴を残して `profiles.target_end_date` を更新）。
  - `enter_development()` を作り直し、`development_started_at` が null のときだけ今の時刻を入れる。もう開発期の行は、最初の `phase_artifacts.created_at`、なければ `now()` で埋める。
  - R3 の持ち越し: `phase_artifacts` の insert を列 `user_id, app_no, phase, body` だけにする。

- [ ] **Step 1:** `tests/db/r4-rls.test.ts` に失敗するテストを書く: 学習者 A は B の project / version / ai_messages を読めない; A は自分の project の `public_id` を update できない（権限エラー）; A は B の project_id で version を insert できない; メンターは全部読める; `extend_target_date` は過去の日付を断り、未来なら履歴が1行増える; `enter_development` 後に `development_started_at` が入り、2回目で変わらない; `phase_artifacts` に `retro` を insert できる; `phase_artifacts` の insert で `id` を指定すると権限エラー。
- [ ] **Step 2:** `npx vitest run tests/db` で失敗を確かめる。
- [ ] **Step 3:** migration を書き、`harness.ts` で R4 も読む。
- [ ] **Step 4:** `npx vitest run tests/db` が通る。
- [ ] **Step 5:** `docs/setup.md` に手順を足してコミット。

### Task 2: プロジェクトのファイルと、プレビュー用の組み立て

**Files:**
- Create: `src/lib/project/files.ts`、`src/lib/project/preview.ts`
- Modify: `src/config/limits.ts`（`PROJECT_FILE_MAX_CHARS = 100_000`、`PROJECT_MAX_FILES = 30`、`PROJECT_TOTAL_MAX_CHARS = 500_000`）
- Test: `tests/unit/project/files.test.ts`、`tests/unit/project/preview.test.ts`

**Interfaces:**
- Produces:
  - `type ProjectFiles = Record<string, string>`
  - `isAllowedPath(path: string): boolean`
  - `validateFiles(files: unknown): { ok: true; files: ProjectFiles } | { ok: false; message: string }`（形・パス・上限・`index.html` 必須。メッセージは画面に出す日本語）
  - `contentTypeFor(path: string): string`（`text/html; charset=utf-8` / `text/css; charset=utf-8` / `text/javascript; charset=utf-8`）
  - `resolveRelative(fromPath: string, ref: string): string | null`（`./`・`../`・フォルダ1段を解決。プロジェクトの外や絶対 URL は null）
  - `buildPreviewHtml(files: ProjectFiles): { html: string; missing: string[] }` — `index.html` の `<link rel="stylesheet" href>` を `<style>` に、`<script src>`（classic）を中身に置きかえる。`<script type="module">` と、モジュールの中の相対 `import` / `export … from` は、import map（`<script type="importmap">`）で各 JS ファイルを `data:text/javascript;base64,…` に対応づけて解決する（モジュールの中の相対 import は、対応づけ前にプロジェクトのルートからのパスに書きかえる）。`http(s):` の URL（CDN）はそのまま残す。見つからないファイルは `missing` に入れる。
- Consumes: なし（`runInIframe(container, { html, css: "", js: "" })` に渡すのは Task 5）。

- [ ] **Step 1:** テストを書く: パスの可否（`index.html` ○、`lib/crypto.js` ○、`a/b/c.js` ×、`../x.js` ×、`x.png` ×、`.js` ×）; 上限を超えると日本語メッセージ; `index.html` が無いと失敗; `resolveRelative("lib/a.js","./b.js") === "lib/b.js"`、`("lib/a.js","../c.js") === "c.js"`、`("a.js","../x.js") === null`; `buildPreviewHtml` で `<link href="style.css">` が `<style>` になる; classic script が中身に置きかわる; `type="module"` の HTML に import map が入り、`./lib/crypto.js` のキーが data URL; 無い `href` が `missing` に入る; `https://cdn.jsdelivr.net/...` は残る; ファイルの中身の `</script>` で要素が閉じない。
- [ ] **Step 2:** 失敗を確かめる → 実装 → `npx vitest run tests/unit/project` が通る。
- [ ] **Step 3:** 実際のブラウザで、`templates/shift-privacy` の `crypto.js` と `store.js` を import するモジュールが `buildPreviewHtml` 経由で動くことを、`tests/browser/project-preview.spec.ts`（Playwright、`page.setContent` ではなく `sandbox="allow-scripts"` の iframe の `srcdoc` に入れて確かめる）で確かめる。
- [ ] **Step 4:** コミット。

### Task 3: シフト管理のひな形（プロジェクトの最初のファイル）と、学習者の Supabase 手順書

**Files:**
- Create: `content/project-templates/shift/`（`index.html`、`style.css`、`app.js`、`config.js`、`lib/crypto.js`、`lib/store.js`、`lib/supabase-backend.js`、`lib/local-backend.js`、`README.md` は入れない）
- Create: `content/project-templates/empty/index.html`（最小の HTML と、`style.css`・`app.js`）
- Create: `src/lib/project/templates.ts`、`tests/unit/project/templates.test.ts`
- Create: `docs/shift-supabase-setup.md`（学習者と Yuki が、学習者の Supabase を作って `templates/shift-privacy/schema.sql` を流し、職場の人を招待し、`config.js` に URL と anon key を書くまでの手順）
- Modify: `next.config.ts`（`content/project-templates` を outputFileTracingIncludes に）、`scripts/check-content.ts`（ひな形が `validateFiles` を通るか）

**Interfaces:**
- Consumes: `validateFiles`（Task 2。並行で作るときは、パスの規則と上限は Global Constraints の値を使い、Task 2 の後でつなぐ）
- Produces: `type TemplateId = "empty" | "shift"`、`loadProjectTemplate(id: TemplateId): ProjectFiles`（`lib/*.js` は `templates/shift-privacy/` のファイルをビルド時に読むのではなく、`content/project-templates/shift/lib/` に写したものを読む。写しが元とずれないことをテストで確かめる）

**ひな形の画面（spec の「最小の画面」）:**
- `config.js`: `export const SUPABASE_URL = "";`、`export const SUPABASE_ANON_KEY = "";`（空なら画面に「config.js に Supabase の URL とキーを書いてください」と出し、`local-backend` で試せる「お試しモード」ボタンを出す）。
- `app.js`: supabase-js を `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm` から import。メールとパスワードでログイン → 合言葉（初回は設定）→ シフトの一覧（日付・時間・名前）と追加。ログアウト。`templates/shift-privacy/demo/app.js` の書き方を土台にする。初心者が読めるように、1関数を短く、日本語のコメント。
- 名前は必ず `store.js` 経由で暗号化して保存する。合言葉と鍵は保存しない。

- [ ] **Step 1:** テストを書く: 2つのひな形が `validateFiles` を通る; `shift` の `lib/*.js` が `templates/shift-privacy/*.js` と同じ中身; `config.js` に値が入っていない; `app.js` が `store.js` の関数を使い、`localStorage.setItem` に合言葉を渡していない（文字列検査で十分）。
- [ ] **Step 2:** 実装 → テストが通る → `npm run content:check` が通る。
- [ ] **Step 3:** `tests/browser/project-template.spec.ts`: `shift` を `buildPreviewHtml` で組み立てて sandbox iframe で開き、お試しモードで合言葉を設定 → 名前「山田 花子」を足す → 一覧に出る、をブラウザで確かめる（Supabase は使わない）。
- [ ] **Step 4:** 手順書を書いてコミット。

### Task 4: プロジェクトの Server Actions

**Files:**
- Create: `src/lib/project/server.ts`（読み書きの関数）、`src/app/development/project/actions.ts`
- Test: `tests/unit/project/actions.test.ts`

**Interfaces:**
- Consumes: Task 1 の表、Task 2 の `validateFiles`、Task 3 の `loadProjectTemplate`
- Produces（すべて `"use server"`、ログイン切れ・開発期でない・入力の誤りは `{ ok: false, message }`）:
  - `createProject(template: TemplateId): Promise<{ ok: true; projectId: string } | Fail>`（すでにあればそれを返す。開発期の学習者だけ）
  - `saveProjectDraft(files: ProjectFiles, baseUpdatedAt: string): Promise<{ ok: true; updatedAt: string } | Fail>`（書きかけ。`updated_at` が `baseUpdatedAt` と違えば「別の画面で変わりました。読みこみ直してください」で断る＝古い中身での上書きを防ぐ）
  - `saveProjectVersion(files: ProjectFiles, note: string): Promise<{ ok: true; versionId: string; updatedAt: string } | Fail>`（書きかけも同じ中身に更新）
  - `restoreProjectVersion(versionId: string): Promise<{ ok: true; versionId: string; files: ProjectFiles; updatedAt: string } | Fail>`（その版の中身で新しい版を作る。note「◯月◯日の版に戻す」）
  - `publishProject(files: ProjectFiles): Promise<{ ok: true; url: string; versionId: string } | Fail>`（新しい版「公開」を作り、admin client で `public_id`（無ければ新しく作る）と `published_version_id` を入れる。URL は `https://${PUBLIC_APP_HOST}/p/${publicId}/`。`PUBLIC_APP_HOST` が無ければ「公開の準備ができていません（メンターに伝えてください）」）
  - `unpublishProject(): Promise<{ ok: true } | Fail>`（`public_id` と `published_version_id` を null に）
  - `src/lib/project/server.ts`: `loadOwnProject(supabase, userId)`、`listVersions(supabase, projectId)`（新しい順、files は含めない）、`loadVersion(supabase, versionId)`
- 版の数の上限は設けない。1日の保存回数は 200 回まで（超えたら「今日の保存は200回までです」）。

- [ ] **Step 1:** R3 の `tests/unit/development-actions.test.ts` の形を土台にテストを書く: 基礎期の人は作れない; 2回作っても1つ; 書きかけの base が古いと断る; 版の保存で版が1つ増え、書きかけも同じ中身; 戻すと新しい版; 公開で URL が返り、2回目の公開で同じ public_id; 非公開で null; `PUBLIC_APP_HOST` 無しで断る; 不正なパスのファイルは日本語メッセージで断る。
- [ ] **Step 2:** 実装 → `npx vitest run tests/unit/project` が通る → typecheck。
- [ ] **Step 3:** コミット。

### Task 5: 公開ホスト（振り分けと、ファイルを返す Route Handler）

**Files:**
- Modify: `src/proxy.ts`
- Create: `src/app/p/[publicId]/[[...path]]/route.ts`、`src/lib/project/public.ts`
- Modify: `.env.example`（`PUBLIC_APP_HOST=127.0.0.1:3000`）、`docs/setup.md`（§: Vercel の Domains で別名を足し、`PUBLIC_APP_HOST` を入れて再デプロイ）
- Test: `tests/unit/proxy.test.ts`（足す）、`tests/unit/project/public.test.ts`

**Interfaces:**
- Consumes: Task 1 の表、Task 2 の `contentTypeFor`・`isAllowedPath`
- Produces:
  - `isPublicAppHost(host: string | null, env = process.env): boolean`（`PUBLIC_APP_HOST` と完全一致。未設定なら常に false）
  - `proxy`: 公開ホストなら Supabase のセッション処理をせず、`/p/` で始まるパスだけ `NextResponse.next()`（Cookie を付けない）、ほかは 404。公開ホストでないとき、`/p/` は 404。
  - `loadPublishedFile(publicId: string, path: string): Promise<{ body: string; contentType: string } | null>`（admin client。`public_id` が一致し `published_version_id` がある行の版から。パスは `isAllowedPath` を通るものだけ。空のパスは `index.html`）
  - Route Handler `GET`: 公開ホストでなければ 404。`/p/<id>`（スラッシュ無し）は `/p/<id>/` へ 308。見つからなければ同じ 404 の本文。ヘッダ: `Content-Type`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`。`Set-Cookie` を付けない。

- [ ] **Step 1:** テストを書く: 公開ホストの判定; 公開ホストの `/login` が 404; 公開ホストでない `/p/x/` が 404; `..`・`%2e%2e`・`%2F`・`\\`・`//` を含むパスが null; 非公開・存在しない・版の無い ID が同じ 404; `index.html` の Content-Type と nosniff; `/p/<id>` が 308; 応答に Set-Cookie が無い。
- [ ] **Step 2:** `node_modules/next/dist/docs/` で Route Handler と `proxy.ts` の書き方を確かめてから実装 → テストが通る。
- [ ] **Step 3:** コミット。

### Task 6: 実装の画面（エディタ・プレビュー・版・公開）

**Files:**
- Create: `src/app/development/project/page.tsx`（`maxDuration` は不要）、`project-editor.tsx`、`file-list.tsx`、`version-list.tsx`、`publish-panel.tsx`、`start-form.tsx`（ひな形を選ぶ）
- Modify: `src/app/development-home.tsx`（タスク分解のレビューを受けたら「実装へ」のリンク）、`src/app/development/[phase]/page.tsx` の次のフェーズの案内（タスク分解のあとは実装）
- Test: `tests/unit/project-editor.test.tsx`、`tests/browser/project.spec.ts`（`E2E_BASE_URL` が無ければ skip）

**Interfaces:**
- Consumes: Task 2 の `buildPreviewHtml`、Task 4 の actions、`runInIframe`・`useSandboxStorage`（キーは `project:1`）、`@/app/_components/code-editor`（言語は拡張子から）、`useDraftSaver` / `createVersionedSave` の考え方（R1 の書きかけ保存）
- 画面: 左にファイル一覧（足す・名前を変える・消す。`index.html` は消せない）、中央にエディタ、右（スマホでは下）にプレビューと「実行」。上に「保存（版にする）」「公開」。版の一覧（日時・ひとこと・開く・戻す）。公開中は URL とコピー、「公開をやめる」。`missing` があればプレビューの上に「見つからないファイル: …」。
- 書きかけは入力が止まって 1 秒後に自動保存。保存中に入力が進んだら、終わったあと最新の中身でもう一度保存する（古い中身で上書きしない）。別の画面で変わったと断られたら、読みこみ直しを案内する。
- プロジェクトが無ければ `start-form`（空から / シフト管理のひな形から）。

- [ ] **Step 1:** テストを書く: reducer（ファイルの追加・改名・削除・`index.html` は消せない・不正な名前は断る）; 自動保存の順番（保存中の入力が失われない）; 公開の成功で URL が出る; `missing` の表示。
- [ ] **Step 2:** 実装 → `npx vitest run` と typecheck と lint が通る → `npm run build` が通る。
- [ ] **Step 3:** `tests/browser/project.spec.ts` を書く（ログインが要るので `E2E_BASE_URL` が無ければ skip）。
- [ ] **Step 4:** コミット。

### Task 7: メンター画面にプロジェクト

**Files:**
- Create: `src/app/mentor/learners/[id]/project-section.tsx`
- Modify: `src/app/mentor/learners/[id]/page.tsx`、`src/lib/mentor.ts`（必要なら）
- Test: `tests/unit/project-section.test.tsx`

**Interfaces:**
- Consumes: Task 4 の `loadOwnProject` 相当（メンターは RLS で全員分を読める）、`listVersions`
- 表示: 公開 URL（あれば）、版の数と最初・最後の日時、版の一覧（ひとこと）、最新の版のファイルを `<pre>` で読むだけ（ファイル名のタブ）。プロジェクトが無ければ「まだプロジェクトはありません」。

- [ ] **Step 1:** テスト → 実装 → 通る → コミット。

## 並べ方
- 第1波（並行、worktree）: Task 1・Task 2・Task 3
- 第2波（並行）: Task 4・Task 5
- 第3波（順番）: Task 6 → Task 7
