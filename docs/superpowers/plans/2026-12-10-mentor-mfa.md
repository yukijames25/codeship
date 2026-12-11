# メンターの二段階認証（MFA）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** メンターのアカウントに、認証アプリ（TOTP、6けたのコード）での二段階認証を入れる。登録・ログイン後の確認・予備の2つめ・パスワード再設定の守り・DB（`is_mentor()`）の二重の守りまで。学習者は何も変わらない。

**Architecture:** 方針は `src/config/mfa.ts` の `MENTOR_MFA_POLICY` 1か所。判定は `src/lib/mfa.ts` の純粋な関数（`mentorMfaGate`・`safeMfaNext`）と、Supabase を読む小さな関数（`readMentorMfaState`・`needsMfaForPasswordChange`）だけで行う。サーバー側の守りは `requireMentor`（ページと redirect してよい action）と `getMentorAccess`（メッセージで返す action）。aal は `getClaims()` の `claims.aal`、認証アプリの有無は `getUser()` の `user.factors`。proxy は変えない。DB は新しい migration で `is_mentor()` に `aal2` を足す（Yuki さんが手で流す。流す前もアプリは動く）。

**Tech Stack:** Next.js 16（App Router・Server Actions）、`@supabase/ssr` + `@supabase/auth-js` 2.120.0 の `auth.mfa.*`（無料枠の TOTP だけ）、Vitest（Supabase はモック）、PGlite（RLS）。

**Spec:** `docs/superpowers/specs/2026-12-10-mentor-mfa-design.md`（各タスクは設計書の該当の節を必ず読む。【決定】は変えない）

## Global Constraints

- **タスクは1から順に1つずつ**走らせる（並べない）。あとのタスクは前のタスクの関数を使う。
- `AGENTS.md`: この Next.js 16 は学習データと違う。Server Actions・`redirect`・Route Handler・proxy に触る前に `node_modules/next/dist/docs/app/api-reference/directives/use-server.md`・`app/guides/data-security.md`・`app/guides/authentication.md`・`app/api-reference/file-conventions/proxy.md` を読む。**`src/proxy.ts` は変えない**。
- 無料の機能だけ: TOTP（`factorType: "totp"`）だけ。SMS・電話・`experimental.recoveryCodes`・パスキーは使わない。
- 認可の判断に `mfa.getAuthenticatorAssuranceLevel()`（引数なし）と `getSession()` を使わない。aal は `getClaims()`、factor は `getUser()`。
- `createSupabaseAdminClient()`（`SUPABASE_SECRET_KEY`）は gate が `ok` になった**あと**だけ作る。サーバーのファイルだけで使う（`"use client"` のファイルから import しない）。
- TOTP の `secret`・`qr_code`・コードをログ・DB・Cookie・URL に出さない。
- DB は**新しいファイルだけ**: `supabase/migrations/20261213000000_mentor_mfa.sql`。既存の migration は1字も変えない。Yuki さんが流す前も、アプリはアプリ側の gate だけで動くこと。
- 本物のメール・ユーザー ID・鍵を書かない（`<MENTOR_EMAIL>`・`<MENTOR_USER_ID>`・`<FACTOR_ID>`、テストは `@example.test`）。
- 画面の言葉は設計書「画面の言葉」をそのまま使う（やさしい日本語）。
- 検証: `npx tsc --noEmit`・`npx vitest run <パス>`・`npm run -s content:check`・`timeout 60 npx eslint <変えたファイル>`。**リポジトリ全体の eslint は走らせない**。Playwright は使わない（本物の TOTP が要るので手での確認にする）。使うなら `--trace off`、`playwright install` はしない。
- コミットは日本語、末尾に次の2行:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_019E2Xz9RNFCveFSuYjN1S3H
  ```

## Review Focus

1. **`aal1` のメンターがサーバーの入口をすりぬけない**: `src/app/mentor/**` のすべての `page.tsx` と `actions.ts` が `requireMentor` か `getMentorAccess` を通る。service role はそのあと。→ タスク2 の見張りテスト。
2. **`next` の開いたリダイレクト**: `//example.com`・`https://…`・`\`・`/mentorx`・`?`/`#` 付きが `safeMfaNext` で `/mentor`（またはパスだけ）になる。→ タスク1。
3. **パスワード再設定の抜け道**: 再設定リンクの `aal1` セッションで、認証アプリ登録ずみのメンターが `updateUser` を呼べない（ページを通らず action を直接呼んでも）。読めないときは止める側。→ タスク4。
4. **ループしない**: setup / verify / 設定画面は `requireMentorSignedIn`（gate を見ない）。verify → `next` → `requireMentor` で再び verify にならない。→ タスク3。
5. **DB の migration で既存のテストがこわれない**: harness は新しい migration を既定では流さない（`applyMentorMfa()` で明示）。学習者の行は aal に関係なく読める。→ タスク5。

---

### Task 1: 方針と判定の部品（`src/config/mfa.ts`・`src/lib/mfa.ts`）

**Files:**
- Create: `src/config/mfa.ts`
- Create: `src/lib/mfa.ts`
- Create: `tests/unit/auth/mfa.test.ts`

**Interfaces:**
```ts
// src/config/mfa.ts
export type MentorMfaPolicy = "off" | "optional" | "required";
export const MENTOR_MFA_POLICY: MentorMfaPolicy = "required";

// src/lib/mfa.ts
export type MfaGate = "ok" | "enroll" | "verify";
export interface MentorMfaState { currentLevel: "aal1" | "aal2"; hasVerifiedFactor: boolean; verifiedFactorIds: string[] }
export function mentorMfaGate(policy: MentorMfaPolicy, s: { currentLevel: "aal1" | "aal2"; hasVerifiedFactor: boolean }): MfaGate;
export function safeMfaNext(next: string | null | undefined): string;          // 既定 "/mentor"
export function verifiedTotpFactors(user: { factors?: { id: string; factor_type: string; status: string }[] } | null): string[];
export async function readMentorMfaState(supabase: SupabaseServerClient, user: User): Promise<MentorMfaState>; // getClaims().claims.aal、読めなければ "aal1"
export async function needsMfaForPasswordChange(supabase: SupabaseServerClient): Promise<"allow" | "verify" | "error">;
```
`needsMfaForPasswordChange` は「役割が mentor・verified TOTP が1つ以上・`aal !== "aal2"`」で `"verify"`。`getUser`・`profiles.role`・`getClaims` のどれかがエラーなら `"error"`。方針には関係なく判定する。

- [ ] **Step 1: 失敗するテストを書く**（`tests/unit/auth/mfa.test.ts`）
  - `describe("mentorMfaGate")`: `it.each` で設計書の表の9マスすべて（例: `required`・factor なし → `"enroll"`、`optional`・factor なし → `"ok"`、`optional`・factor あり・aal1 → `"verify"`、`off` は全部 `"ok"`、aal2 は全部 `"ok"`）。
  - `describe("safeMfaNext")`: `it.each`。通る → `/mentor`・`/mentor/learners/abc`・`/auth/set-password`。`/mentor` になる → `""`・`null`・`/`・`/mentorx`・`/auth/set-password/x`・`/auth/callback`・`//example.com`・`https://example.com/mentor`・`/mentor\\..`。`/auth/set-password?x=1` → `/auth/set-password`、`/mentor/learners/abc#a` → `/mentor/learners/abc`。
  - `describe("verifiedTotpFactors")`: `unverified` と `phone` を数えない。
  - `describe("readMentorMfaState")`: `getClaims` が `{ claims: { aal: "aal2" } }` → `currentLevel: "aal2"`、エラー → `"aal1"`。
  - `describe("needsMfaForPasswordChange")`: メンター・verified・aal1 → `"verify"`／メンター・aal2 → `"allow"`／メンター・factor なし → `"allow"`／unverified だけ → `"allow"`／学習者 → `"allow"`／`profiles` がエラー → `"error"`／`getClaims` がエラー → `"error"`。
- [ ] **Step 2: 失敗を確かめる** `npx vitest run tests/unit/auth/mfa.test.ts`
- [ ] **Step 3: 実装する**（`safeMfaNext` は `?`・`#` の前だけを見て、`\` を含む・`//` で始まる・`/` で始まらないものを全部 `/mentor`）
- [ ] **Step 4: 確かめる** `npx vitest run tests/unit/auth/mfa.test.ts && npx tsc --noEmit && timeout 60 npx eslint src/config/mfa.ts src/lib/mfa.ts tests/unit/auth/mfa.test.ts`
- [ ] **Step 5: コミット** 「メンターの二段階認証の方針と判定の部品を足す」

### Task 2: サーバーの入口（`requireMentor`・`getMentorAccess`・メンターの action）

**Files:**
- Modify: `src/lib/auth.ts`
- Modify: `src/app/mentor/ai-check/actions.ts`、`src/app/mentor/invite/actions.ts`（`getUserRoleOrNull` → `getMentorAccess`）
- Create: `tests/unit/auth/require-mentor.test.ts`、`tests/unit/auth/mentor-guard.test.ts`
- Modify: `tests/unit/auth/create-invite.test.ts`（モックを `getMentorAccess` に合わせる。ai-check のテストがあれば同じく）

**Interfaces:**
```ts
export type MentorAccess = "ok" | "signed_out" | "not_mentor" | "mfa";
export async function requireMentor(nextPath?: string): Promise<{ userId: string; profile: Profile }>;
//   学習者 → notFound()、enroll → redirect("/mentor/mfa/setup")、verify → redirect(`/mentor/mfa/verify?next=${encodeURIComponent(safeMfaNext(nextPath))}`)
export async function requireMentorSignedIn(): Promise<{ userId: string; profile: Profile; user: User }>; // 役割だけ。MFA の画面用
export async function getMentorAccess(): Promise<MentorAccess>;  // 例外は "signed_out"
export const MFA_PENDING_MESSAGE = "確認コードの入力がまだです。ページを読みなおしてください。";
```
`requireUser` が持っている `getUser()` の `user` を内部で使い回し、`getUser` を2回呼ばない（内部関数 `loadUserAndProfile()` を切り出す）。ページは `requireMentor("/mentor/learners/" + id)` のように自分のパスを渡してよい（省略時 `/mentor`）。

- [ ] **Step 1: 失敗するテストを書く**
  - `require-mentor.test.ts`（`@/lib/supabase/server` と `next/navigation` をモック、`MENTOR_MFA_POLICY` は `"required"`）: 学習者 → `notFound` が呼ばれる／メンター・factor なし → `redirect("/mentor/mfa/setup")`／メンター・verified・aal1 → `redirect` の引数が `/mentor/mfa/verify?next=%2Fmentor` で始まる／aal2 → プロフィールを返す／`requireMentorSignedIn` は aal1 でも通る。`getMentorAccess`: 未ログイン → `"signed_out"`、学習者 → `"not_mentor"`、aal1 → `"mfa"`、aal2 → `"ok"`。
  - `create-invite.test.ts` に追加: `getMentorAccess` が `"mfa"` → `{ ok: false, message: MFA_PENDING_MESSAGE }` で、`createSupabaseAdminClient` が**呼ばれない**。ai-check も同じ1件。
  - `mentor-guard.test.ts`（見張り）: `src/app/mentor/**/page.tsx` と `**/actions.ts` を `readdir` で集め、`src/app/mentor/mfa/**` を除く全ファイルの本文に `requireMentor(` か `getMentorAccess(` があること。`getUserRoleOrNull` が無いこと。`mfa/**` のファイルは `requireMentorSignedIn(` があること（タスク3 の前はファイルが無いので空でよい）。
- [ ] **Step 2: 失敗を確かめる** `npx vitest run tests/unit/auth`
- [ ] **Step 3: 実装する**（ai-check・invite は `access !== "ok"` のときそれぞれのメッセージを返し、その前に admin を作らない）
- [ ] **Step 4: 確かめる** `npx vitest run tests/unit/auth tests/unit && npx tsc --noEmit && timeout 60 npx eslint src/lib/auth.ts src/app/mentor/ai-check/actions.ts src/app/mentor/invite/actions.ts tests/unit/auth/require-mentor.test.ts tests/unit/auth/mentor-guard.test.ts tests/unit/auth/create-invite.test.ts`
- [ ] **Step 5: コミット** 「メンターの画面と操作で二段階認証を確かめる」

### Task 3: 登録と確認の画面（`/mentor/mfa/setup`・`/mentor/mfa/verify`）とログイン後の行き先

**Files:**
- Create: `src/app/mentor/mfa/setup/page.tsx`、`setup/actions.ts`、`setup/setup-form.tsx`（`"use client"`）
- Create: `src/app/mentor/mfa/verify/page.tsx`、`verify/actions.ts`、`verify/verify-form.tsx`（`"use client"`）
- Create: `src/lib/mfa-messages.ts`（画面の言葉の定数。設計書「画面の言葉」）
- Modify: `src/app/login/actions.ts`
- Create: `tests/unit/auth/mfa-setup.test.ts`、`tests/unit/auth/mfa-verify.test.ts`、`tests/unit/auth/login-redirect.test.ts`

**Interfaces:**
```ts
// setup/actions.ts
export type StartEnrollResult = { ok: true; factorId: string; qrDataUrl: string; secretGroups: string } | { ok: false; message: string };
export async function startTotpEnroll(): Promise<StartEnrollResult>;   // 未確認の totp を unenroll → enroll({ factorType: "totp", friendlyName: `スマホ-${日時}`, issuer: "codeship" })
export interface MfaFormState { message: string | null }
export async function confirmTotpEnroll(prev: MfaFormState, fd: FormData): Promise<MfaFormState>; // challengeAndVerify → redirect("/mentor?mfa=registered")
// verify/actions.ts
export async function verifyTotp(prev: MfaFormState, fd: FormData): Promise<MfaFormState>; // factorId は verifiedTotpFactors に入っているものだけ。challenge → verify → redirect(safeMfaNext(next))
export function isSixDigits(code: string): boolean; // /^\d{6}$/
```
- `qrDataUrl` は `"data:image/svg+xml;utf-8," + encodeURIComponent(totp.qr_code)`、`secretGroups` は4文字ずつ空白で区切る。どちらも `console` に出さない。
- `setup/page.tsx` は `requireMentorSignedIn()`。factor が verified 済みなら `/mentor/mfa` へ。`verify/page.tsx` は `requireMentorSignedIn()`。aal2 なら `safeMfaNext(next)` へ、factor なしなら setup へ。factor が2つ以上なら `<select>` でえらべる（既定は最初）。
- `redirect` は `try` の外で呼ぶ。`/mentor` のトップは `?mfa=registered` のとき「予備の案内」を出す（`src/app/mentor/page.tsx` に1行）。
- `login`: サインイン後、`profiles.role === "mentor"` なら `readMentorMfaState` + `mentorMfaGate` で `verify` → `/mentor/mfa/verify`、`enroll` → `/mentor/mfa/setup`、`ok` → `/mentor`。学習者・役割が読めない → これまでどおり `/`。

- [ ] **Step 1: 失敗するテストを書く**
  - `mfa-setup.test.ts`: `startTotpEnroll` は先に unverified の totp を `unenroll` してから `enroll` を呼ぶ（呼び順を `mock.invocationCallOrder` で）／`enroll` の引数が `factorType: "totp"`・`issuer: "codeship"`／`qrDataUrl` が `data:image/svg+xml;utf-8,` で始まる。`confirmTotpEnroll`: `"12345"`・`"abcdef"` → 「6けたの数字を入れてください。」で `challengeAndVerify` を呼ばない／エラー → 「数字がちがうか、時間がすぎました。…」／成功 → `redirect("/mentor?mfa=registered")`。
  - `mfa-verify.test.ts`: 6けた以外は `challenge` を呼ばない／知らない `factorId` は使わない（最初の verified を使う）／`verify` がエラー → まちがいのメッセージ／成功・`next=/auth/set-password` → `redirect("/auth/set-password")`／成功・`next=//example.com` → `redirect("/mentor")`。
  - `login-redirect.test.ts`: メンター aal1・verified → `/mentor/mfa/verify`／メンター factor なし → `/mentor/mfa/setup`／学習者 → `/`。
  - 見張り（タスク2 の `mentor-guard.test.ts`）が `mfa/**` の新しいファイルで通ること。
- [ ] **Step 2: 失敗を確かめる** `npx vitest run tests/unit/auth`
- [ ] **Step 3: 実装する**（use-server.md を読んでから）
- [ ] **Step 4: 確かめる** `npx vitest run tests/unit/auth && npx tsc --noEmit && npm run -s content:check && timeout 60 npx eslint src/app/mentor/mfa src/app/login/actions.ts src/app/mentor/page.tsx src/lib/mfa-messages.ts tests/unit/auth`
- [ ] **Step 5: コミット** 「二段階認証の登録と確認の画面を足す」

### Task 4: パスワード再設定の守りと設定画面（`/auth/set-password`・`/mentor/mfa`）

**Files:**
- Modify: `src/app/auth/set-password/actions.ts`、`src/app/auth/set-password/page.tsx`
- Create: `src/app/mentor/mfa/page.tsx`、`src/app/mentor/mfa/actions.ts`、`src/app/mentor/mfa/factor-list.tsx`（`"use client"`）
- Create: `tests/unit/auth/set-password-mfa.test.ts`、`tests/unit/auth/mfa-settings.test.ts`

**Interfaces:**
```ts
// mfa/actions.ts（どれも先に requireMentorSignedIn と getClaims で aal2 を確かめる。aal1 なら MFA_PENDING_MESSAGE）
export async function removeTotpFactor(factorId: string): Promise<{ ok: true } | { ok: false; message: string }>;
//   verified が1つだけ かつ MENTOR_MFA_POLICY === "required" → 「最後の1つは消せません。先に新しい端末を登録してください。」
//   factorId が自分の verified に無い → unenroll を呼ばない
export async function startBackupEnroll(): Promise<StartEnrollResult>;  // タスク3 の enroll の中身を共有（friendlyName は重ならない）
export async function confirmBackupEnroll(prev: MfaFormState, fd: FormData): Promise<MfaFormState>;
```
- `setPassword`: 入力チェックのあと、`updateUser` の**前**に `needsMfaForPasswordChange`。`"verify"` → `try` の外で `redirect("/mentor/mfa/verify?next=%2Fauth%2Fset-password")`。`"error"` → 「パスワードを設定できませんでした。時間をおいてもう一度お試しください」を返し、`updateUser` を呼ばない。`updateUser` のエラーは今と同じ文。
- `set-password/page.tsx`: ログインを確かめたあと、同じ判定で `"verify"` なら同じ所へ redirect（`"error"` はページを出す。action が止める）。
- 設定画面: 一覧（名前・登録日）、「知らないものがあれば、だれかに乗っ取られているかもしれません。」、予備の案内、予備を追加（QR → 6けた）、消すボタン。

- [ ] **Step 1: 失敗するテストを書く**
  - `set-password-mfa.test.ts`: メンター・verified・aal1 → `redirect` が `/mentor/mfa/verify?next=%2Fauth%2Fset-password` で、`updateUser` が**呼ばれない**／メンター・aal2 → `updateUser` が呼ばれる／メンター・factor なし → 呼ばれる／unverified だけ → 呼ばれる／学習者 → 呼ばれる／`profiles` がエラー → 呼ばれず「時間をおいて」のメッセージ、`redirect` も呼ばれない／`page.tsx` を呼ぶとメンター・aal1 で同じ所へ redirect。
  - `mfa-settings.test.ts`: aal1 → 3つの action とも `MFA_PENDING_MESSAGE`・`unenroll`/`enroll` を呼ばない／verified 1つ・`required` → 最後の1つのメッセージで `unenroll` を呼ばない／2つ → `unenroll({ factorId })`／ほかの人の ID → 呼ばない。
- [ ] **Step 2: 失敗を確かめる** `npx vitest run tests/unit/auth`
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 確かめる** `npx vitest run tests/unit/auth && npx tsc --noEmit && timeout 60 npx eslint src/app/auth/set-password src/app/mentor/mfa tests/unit/auth/set-password-mfa.test.ts tests/unit/auth/mfa-settings.test.ts`
- [ ] **Step 5: コミット** 「パスワード再設定で二段階認証を確かめ、認証アプリの設定画面を足す」

### Task 5: DB の二重の守り（新しい migration）と手順書

**Files:**
- Create: `supabase/migrations/20261213000000_mentor_mfa.sql`
- Modify: `tests/db/auth-shim.sql`（`auth.jwt()` を足すだけ）、`tests/db/harness.ts`（`applyMentorMfa()` と `asUser(id, { aal })` の任意の引数を足す。既定は流さない）
- Create: `tests/db/mentor-mfa-rls.test.ts`
- Create: `docs/mentor-mfa.md`（Yuki さん用: 有効化の確かめ・流す順番・鍵をなくしたとき・戻す SQL）

**Interfaces:**
- migration: 設計書「DB の二重の守り」の `create or replace function public.is_mentor()` をそのまま。先頭のコメントに「流す順番」と「戻す SQL」（r1 の本文そのまま）を全文で書く。ポリシーと grant は変えない。2回流しても安全。
- shim: `create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;` と `grant execute … to anon, authenticated, service_role`。
- harness: `switchRole` で `request.jwt.claims` に `{"sub": id, "aal": aal}` を入れる（`aal` の既定は `"aal1"`）。

- [ ] **Step 1: 失敗するテストを書く**（`mentor-mfa-rls.test.ts`、`createTestDb()` → `applyMentorMfa()`）
  - メンター aal1: ほかの学習者の `submissions` が0行、自分の `profiles` の行は1行。
  - メンター aal2: 全員の `submissions` と `profiles` が読める。
  - 学習者 aal1 / aal2: どちらも自分の行だけ（他人は0行）。
  - `applyMentorMfa()` を2回流してもエラーにならない。
  - migration の本文に「戻す SQL」の行（`create or replace function public.is_mentor()` が2回以上）があること。
- [ ] **Step 2: 失敗を確かめる** `npx vitest run tests/db/mentor-mfa-rls.test.ts`
- [ ] **Step 3: 実装する**（既存の migration は変えない。既存の DB テストは新しい migration を流さないので、そのまま通ること）
- [ ] **Step 4: 手順書を書く**（設計書「鍵をなくしたとき」「Yuki さんがすること」「自動チェック用の Chrome のセッション」をやさしい日本語で。メール・ID はプレースホルダー。Phone は有効にしない（有料）と書く）
- [ ] **Step 5: 確かめる** `npx vitest run tests/db tests/unit/auth && npx tsc --noEmit && npm run -s content:check && timeout 60 npx eslint tests/db/harness.ts tests/db/mentor-mfa-rls.test.ts`
- [ ] **Step 6: 手での確認の項目を手順書の最後に書く**（登録 → ログアウト → ログイン → コード → メンター画面／予備の追加・消す／再設定リンクで verify に行く／migration のあとも学習者の画面が同じ）
- [ ] **Step 7: コミット** 「is_mentor() に二段階認証を足す migration と手順書を足す」
