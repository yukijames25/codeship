# シフト管理の名前の暗号化ひな形 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 職場で共有するシフト管理アプリ用に、名前をブラウザで暗号化して保存するひな形（ライブラリ・保存の層・動く見本・Supabase 用の表と RLS の案・説明書）を作る。

**Architecture:** 依存のない素の JS（ES モジュール、JSDoc、`// @ts-check`）で `templates/shift-privacy/` に置く。暗号は Web Crypto（PBKDF2-SHA256 → AES-GCM 256）。保存先は「バックエンド」という小さな約束（get/put/list）にし、見本では `localStorage`、本番では Supabase を差しこむ。codeship 本体（`src/`）には触れない。

**Tech Stack:** Web Crypto（ブラウザと Node 22 の `globalThis.crypto.subtle`）、Vitest、Playwright（確認スクリプトだけ）。

**Spec:** `docs/superpowers/specs/2026-12-04-shift-app-privacy.md`

## Global Constraints
- 合言葉と鍵は、サーバー（バックエンド）に一度も渡さない。バックエンドに入るのは、塩・回数・確認用の暗号文・名前の暗号文・シフトの日時だけ。
- 鍵は `extractable: false`。PBKDF2-SHA256、回数の既定は **600000**、塩は 16 バイト、IV は 12 バイトで毎回新しく作る。
- 暗号文の形は `v1.<ivのbase64>.<暗号文のbase64>`。
- 確認用の文は `codeship-shift-ok`（合言葉が正しいかを、名前を復号する前に確かめる）。
- 新しい npm 依存なし。¥0。DB・SQL を実際に流さない（`schema.sql` は案として置くだけ）。
- `src/**`、`content/**`、`scripts/sim/**` に触れない。
- 説明書・画面の文は日本語。画面の文は やさしい です・ます体。本物のメールアドレスを書かない。
- Playwright は `--trace off`。`playwright install` はしない。
- コードは初心者（HTML/CSS/JS を3週間学んだ人）が読める書き方にする。1関数は短く、各関数に日本語の JSDoc を付ける。

## Review Focus
1. 間違った合言葉: 名前の復号で落ちる前に `checkPassphrase` が false を返し、画面は「合言葉が違います」と出す（例外で画面が止まらない）。
2. 暗号文の改ざん・形の崩れ（`v1.` で始まらない、base64 でない）: `decryptText` は `DecryptError` を投げる。見本は「読めない名前」と出して他の行は表示する。
3. 同じ名前を2回暗号化: IV が違うので暗号文も違う（暗号文から同じ人だと分からない）。
4. 日本語・絵文字・空文字の名前: そのまま往復する。空文字は保存の層で断る。
5. 合言葉の変更: 途中で失敗しても、古い鍵で読める状態が残る（全部を新しい鍵で作ってから、まとめて置きかえる）。

---

### Task 1: 暗号のライブラリ

**Files:**
- Create: `templates/shift-privacy/crypto.js`
- Test: `tests/unit/templates/shift-privacy-crypto.test.ts`

**Interfaces:**
- Produces（すべて `export`、async は Promise を返す）:
  - `DEFAULT_ITERATIONS = 600000`、`VERIFIER_TEXT = "codeship-shift-ok"`
  - `class DecryptError extends Error`
  - `newSalt(): string`（16 バイトの base64）
  - `deriveKey(passphrase: string, saltB64: string, iterations?: number): Promise<CryptoKey>`（空の合言葉は `Error`）
  - `encryptText(key, text: string): Promise<string>`（`v1.<iv>.<ct>`）
  - `decryptText(key, payload: string): Promise<string>`（失敗はすべて `DecryptError`）
  - `makeVerifier(key): Promise<string>`、`checkPassphrase(key, verifier: string): Promise<boolean>`（例外を投げない）

- [ ] **Step 1: 失敗するテストを書く** — 次の名前と中身で:
  - 「日本語・絵文字・長い名前が往復する」（`"山田 花子"`, `"🍣すし"`, 200文字）
  - 「同じ名前でも暗号文が毎回ちがう」
  - 「形は v1.<iv>.<ct> で、iv は 12 バイト」
  - 「ちがう合言葉の鍵では DecryptError」
  - 「改ざん（暗号文の1文字を変える）・v1 でない・base64 でない・部分が足りないものは DecryptError」
  - 「checkPassphrase は正しい合言葉で true、ちがう合言葉で false（投げない）」
  - 「鍵は取り出せない（extractable が false）」
  - 「空の合言葉は deriveKey が断る」
  - 「回数の既定は 600000」（テストの速さのため、他のテストは回数 1000 を渡す）
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/templates` / Expected: FAIL（モジュールが無い）
- [ ] **Step 3: 実装する** — base64 は `btoa`/`atob` と `Uint8Array` で（Node 22 にもある）。TS のテストから .js を読むとき型で `typecheck` が落ちるなら、同じ場所に `crypto.d.ts` を置く。
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/templates && npm run typecheck && npm run lint` / Expected: PASS
- [ ] **Step 5: コミット** — `git commit -m "feat(templates): シフト管理の名前を暗号化するライブラリ"`

### Task 2: 保存の層（バックエンドの約束と、合言葉の変更）

**Files:**
- Create: `templates/shift-privacy/store.js`、`templates/shift-privacy/memory-backend.js`、`templates/shift-privacy/local-backend.js`
- Test: `tests/unit/templates/shift-privacy-store.test.ts`

**Interfaces:**
- Consumes: Task 1 の全部。
- Produces:
  - バックエンドの約束（JSDoc の typedef `Backend`）: `getWorkspace(): Promise<Workspace|null>`、`putWorkspace(w: Workspace)`、`listStaff(): Promise<StaffRow[]>`、`putStaff(rows: StaffRow[])`（渡した行で置きかえ／足す。id で上書き）、`listShifts(): Promise<ShiftRow[]>`、`putShift(row: ShiftRow)`、`replaceAll(w: Workspace, staff: StaffRow[])`（合言葉の変更用。一度に置きかえる）。
  - `Workspace = { salt: string, iterations: number, verifier: string }`、`StaffRow = { id: string, nameEnc: string }`、`ShiftRow = { id: string, staffId: string, date: string, start: string, end: string }`
  - `createMemoryBackend(): Backend`（テスト用）、`createLocalBackend(storage: Storage, prefix = "shift-privacy:"): Backend`
  - `setupWorkspace(backend, passphrase, iterations?): Promise<CryptoKey>`（もうあれば `Error`）
  - `unlock(backend, passphrase): Promise<CryptoKey|null>`（合言葉が違えば null）
  - `addStaff(backend, key, name: string): Promise<StaffRow>`（前後の空白を除いて空なら `Error`）
  - `listStaffNames(backend, key): Promise<{ id: string, name: string | null }[]>`（読めない行は `name: null`。他の行は返す）
  - `addShift(backend, row: Omit<ShiftRow,"id">): Promise<ShiftRow>`（`staffId` が無ければ `Error`）
  - `changePassphrase(backend, oldKey, newPassphrase, iterations?): Promise<CryptoKey>`（全員を新しい鍵で作り直してから `replaceAll` を1回だけ呼ぶ）
  - id は `crypto.randomUUID()`。

- [ ] **Step 1: 失敗するテストを書く**（`createMemoryBackend` と、回数 1000 で）:
  - 「setup → addStaff → listStaffNames で名前が戻る。バックエンドの中身のどこにも名前と合言葉の文字列が無い」（`JSON.stringify` した全データに `"山田"` も合言葉も含まれない）
  - 「unlock はちがう合言葉で null」
  - 「壊れた行が1つあっても、他の行は名前が出て、壊れた行は null」
  - 「空白だけの名前は断る」「無い staffId のシフトは断る」
  - 「changePassphrase のあと、新しい合言葉で全員読めて、古い合言葉では unlock が null」
  - 「changePassphrase の途中（2人目の暗号化）で失敗したら replaceAll は呼ばれず、古い合言葉で全員読める」（`encryptText` の失敗はバックエンドの差しかえではなく、`vi.spyOn` などで起こす）
  - 「createLocalBackend は Storage に prefix 付きのキーで入れ、作り直しても読める」（Storage は Map を使った偽物）
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/templates` / Expected: FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/templates && npm run typecheck && npm run lint` / Expected: PASS
- [ ] **Step 5: コミット** — `git commit -m "feat(templates): 暗号化した名前を保存する層と、合言葉の変更"`

### Task 3: 動く見本（ブラウザ）

**Files:**
- Create: `templates/shift-privacy/demo/index.html`、`demo/style.css`、`demo/app.js`
- Create: `scripts/templates/check-shift-demo.cjs`（Playwright の確認スクリプト。テストの一式には入れない）

**Interfaces:**
- Consumes: Task 2 の `createLocalBackend(localStorage)`、`setupWorkspace`、`unlock`、`addStaff`、`listStaffNames`、`addShift`、`changePassphrase`。
- 画面（`index.html` だけで開ける。`<script type="module">`。サーバーは `npx serve` などの静的配信で足りる）:
  - 初回: 「職場の合言葉を決めます」と合言葉の入力欄 2つ（確認用）→「はじめる」。8文字未満は「合言葉は8文字以上にします」。
  - 2回目から: 「合言葉を入れてください」→「ひらく」。違えば「合言葉が違います」。
  - ひらいたあと: スタッフを足す欄、シフトを足す欄（スタッフを選ぶ・日付・開始・終了）、シフトの表（日付・名前・時間。読めない名前は「（読めない名前）」）、「合言葉を変える」。
  - 「サーバーに入っている中身を見る」ボタンで、`localStorage` の中身をそのまま表示する（名前が暗号文になっていることを見せる）。
  - 合言葉と鍵は変数にだけ持つ。再読み込みで消える（もう一度合言葉を入れる）。
  - 幅 390px で横スクロールしない。
- `check-shift-demo.cjs`: 静的サーバーを立て（Node の `http` で `templates/shift-privacy` を配る）、Chromium で初回設定 → スタッフ「山田 花子」→ シフト1件 → 表に「山田 花子」が出る → `localStorage` の全値に「山田」と合言葉が無い → 再読み込みして違う合言葉で「合言葉が違います」→ 正しい合言葉で表に出る → 390px で `scrollWidth <= clientWidth`。失敗で exit 1。`package.json` に `"templates:check": "node scripts/templates/check-shift-demo.cjs"` を足す。

- [ ] **Step 1: 確認スクリプトを先に書き、動かして失敗を確かめる** — Run: `npm run templates:check` / Expected: FAIL（画面が無い）
- [ ] **Step 2: 画面を作る**
- [ ] **Step 3: 通ることを確かめる** — Run: `npm run templates:check && npm run lint` / Expected: PASS（`--trace` は使わないスクリプト。`playwright install` はしない）
- [ ] **Step 4: コミット** — `git commit -m "feat(templates): 暗号化したシフト表の動く見本"`

### Task 4: Supabase 用の案と説明書

**Files:**
- Create: `templates/shift-privacy/supabase-backend.js`、`templates/shift-privacy/schema.sql`、`templates/shift-privacy/README.md`
- Test: `tests/unit/templates/shift-privacy-supabase.test.ts`

**Interfaces:**
- Consumes: Task 2 の `Backend` の約束。
- Produces: `createSupabaseBackend(client, workspaceId: string): Backend`（`client` は supabase-js の client を外から渡す。このファイルは supabase-js を import しない）。`replaceAll` は Postgres の関数 `rotate_workspace(p_workspace uuid, p_salt text, p_iterations int, p_verifier text, p_staff jsonb)` を `client.rpc` で1回呼ぶ。
- `schema.sql`（流さない。案）: 表 `workspaces(id, salt, iterations, verifier, created_at)`、`workspace_members(workspace_id, user_id, role)`、`staff(id, workspace_id, name_enc)`、`shifts(id, workspace_id, staff_id, date, start_time, end_time)`。全部に RLS を有効にし、`workspace_members` に自分がいる職場の行だけ select/insert/update/delete できる。`rotate_workspace` は1つのトランザクションで workspaces と staff を置きかえ、呼んだ人がその職場の `role = 'manager'` でなければ断る。`name_enc` に `check (name_enc like 'v1.%')`。
- `README.md`（Yuki 向け、日本語）: 何を守り、何を守らないか（設計メモの「限界」と同じ）、ファイルの一覧、見本の開き方、`npm run templates:check`、Supabase で使うときの手順（表を作る → RLS を確かめる → `createSupabaseBackend` を渡す）、合言葉の配り方と変え方、学習者に任せる所と Yuki が用意する所。

- [ ] **Step 1: 失敗するテストを書く**（偽の client: `from(table)` が select/insert/upsert/eq を記録し、`rpc` を記録する）:
  - 「putStaff は staff 表に workspace_id 付きで upsert する。中身に平文の名前が無い」
  - 「listStaff は workspace_id で絞って読む」
  - 「replaceAll は rotate_workspace を1回だけ rpc で呼ぶ」
  - 「client がエラーを返したら Error を投げる（文にエラーの message を含む）」
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/templates` / Expected: FAIL
- [ ] **Step 3: 実装と schema.sql と README を書く**
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/templates && npm run typecheck && npm run lint && npm run templates:check` / Expected: PASS
- [ ] **Step 5: コミット** — `git commit -m "feat(templates): Supabase で使うための表・RLS の案と説明書"`
