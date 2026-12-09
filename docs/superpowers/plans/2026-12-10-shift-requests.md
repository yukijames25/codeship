# シフト希望（入れる・しめきり・削る・不足）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** シフト管理のひな形に、スタッフが自分のシフトを入れる・受付の期間としめきり・店長が外す/時間を変える・「わたし」と「みんな」の画面・曜日と日の必要な人数と不足（`-1`）を足し、古い DB と始めている学習者のプロジェクトを、データと学習者のコードを壊さずに上げられるようにする。

**Architecture:** 決まりは `lib/rules.js`（ブラウザ・お試し）と SQL の RLS・`private` の助けの関数（本番）の2か所に同じ形で書き、1つの権限のケース表を memory-backend・fake-supabase・PGlite（本物の SQL）の3つに流してずれを見つける。学習者が呼ぶのは `lib/store.js` の部品だけで、並べかえ・数え上げ・表示の文はすべて部品が作る。始めている人には、`lib/*` だけを入れかえる「部品を新しくする」ボタンを開発の画面に足す。

**Tech Stack:** 素の ES モジュール（学習者のひな形）、Supabase（RLS・security definer の関数・btree_gist の exclude）、Next.js 16 Server Actions、Vitest + PGlite、Playwright（偽の supabase-js）。

**Spec:** `docs/superpowers/specs/2026-12-10-shift-requests-design.md`（§番号はこの設計書のもの。各タスクは設計書の該当 § を必ず読む）

## Global Constraints

- DB の変更は**新しい SQL ファイルだけ**: シフトのアプリ用は `templates/shift-privacy/upgrade-002-requests.sql`（メンターが友だちの Supabase で手で流す）と、最後の形に書き直す `templates/shift-privacy/schema.sql`。codeship 自身の DB（`supabase/migrations/`）は**変えない**（この計画では要らない）。
- どの upgrade も2回流して安全（`if not exists`・`create or replace`・`drop … if exists` → `add`/`create`）。データを消さない・直さない。悪い行があれば `raise exception` で何も変えずに止まる。
- 道すじのテスト（`tests/unit/project/templates.test.ts`）の決まり: 道すじの本文に `function 名前(`・`addEventListener(`・`=>`・`&&`・`||`・`continue` を書かない。ヒントは `>-` の折りたたみ文字列なので、コードは**インラインのバッククォートだけ**（``` のブロックを書かない）。開発者ツールを使う done_check を書かない。
- ひな形の `index.html` は骨組みのまま（`<input|button|table|section|form` のタグを書かない）。
- 答えのアプリ（`templates/shift-app-answer/`）の `config.js` と `lib/*` は、ひな形（`content/project-templates/shift/`）と**1字も同じ**。ひな形の `lib/*` は `templates/shift-privacy/` と**1字も同じ**（`memory-backend.js` はテスト専用で、どちらにも入れない）。lib を変えるタスクは、変えたファイルを3か所すべてにコピーしてからコミットする。
- 学習者に使わせない書き方: `map`・`filter`・`find`・アロー関数・`&&`・`||`・`!`・`continue`・`break`・`classList`・`dataset`・`event.target`・`change` イベント・`type="month"`・`{ 名前 }` の省略。条件は入れ子の `if` と `=== true`/`=== false`/`=== null`。新しく教えるのは `className` だけ。
- 名前はブラウザで暗号化したまま（`name_enc` は `v1.` の暗号文だけ）。平文で足してよいのは日付・時間・数・状態・ひもづけだけ。自由な文字の列を足さない。アプリに service_role キーを入れない。
- 時間は30分きざみ。開始 `^([01]\d|2[0-3]):(00|30)$`、終了 `^(([01]\d|2[0-3]):(00|30)|24:00)$`、開始 < 終了（文字のくらべ）。終了の `"00:00"` は部品が `"24:00"` に直す。日本時間（`Asia/Tokyo`）固定。
- 検証は `npx tsc --noEmit`・`npx vitest run <対象>`・`npm run -s content:check`。**リポジトリ全体の eslint は走らせない**（止まる）。Playwright は `npx playwright test <spec> --trace off` だけ。`playwright install` はしない。
- 本物のメールアドレス・API キー・モデル名をコード・文書・コミットに書かない（テストのメールは `@example.test`）。費用 ¥0（Edge Functions・cron・有料の機能を使わない）。
- `AGENTS.md`: Next.js 16 のコード（タスク4）を書く前に `node_modules/next/dist/docs/` の Server Actions の項を読む。
- コミットのメッセージは日本語。

## Review Focus

1. **端末の時計がずれている**（進んでいる・おくれている）: store.js は日付としめきりで先に断らず、そのまま送る（本番はサーバー、お試しは backend が決める）。→ タスク7 の「時計で先に断らない」テスト。
2. **前のアプリで作ったお試しのデータ**（`status` の無い行、重なった行、`09:15`、終了が開始より前）が localStorage に残っている: どの部品も例外を出さずに一覧・全体表を返す。→ タスク5・タスク7 の「古い行」テスト。
3. **同じ名前を2人が同時にえらぶ**: 後の人には「その名前は、ほかの人がえらんでいます」が出て、シフトの「同じシフトが、もう入っています」（23505 の言いかえ）にはならない。→ タスク2（`claim_staff` が `unique_violation` を受けて同じ文で投げる）・タスク3。
4. **保存前の編集があるまま「部品を新しくする」を押す**: 画面の今の中身（`app.js` の未保存の編集をふくむ）を送り、`lib/` のひな形のファイルだけが変わる。学習者が自分で足した `lib/` の別ファイルは残る。→ タスク4。
5. **期間が1つも無い・全部終わっている**: 期間の select が空のまま押しても「期間をえらんでください」（英語の TypeError にならない）。終わった期間は `getEntryStatus` が「この期間は、もう終わっています」・`open: false`。→ タスク7。

---

## 波（並べて走らせる単位）

| 波 | タスク | 前に要るもの |
|---|---|---|
| 1 | 1 rules.js / 2 SQL（schema・upgrade・verify）/ 3 supabase-backend.js / 4 「部品を新しくする」 | なし（4つは別のファイル） |
| 2 | 5 local-backend・memory-backend / 6 fake-supabase | 5 は 1。6 は 2 の決まり（文と名前）だけ |
| 3 | 7 store.js / 8 権限のケース表（3つの実行先） | 7 は 1・5。8 は 1・2・3・5・6 |
| 4 | 9 答えのアプリ + ブラウザのテスト / 10 道すじ + ひな形 / 11 手順書と README | 9 は 3・6・7。10 は 7。11 は 2・7 |

同じファイルに触るのは `tests/unit/project/templates.test.ts` だけ: タスク1 は `LIB_FILES`、タスク9 は `describe("メンター用の答え…")` の中、タスク10 は `describe("loadProjectTemplate")` と `describe("loadProjectGuide")` の中だけを直す（波4 の2つは別の塊なので、合わせるときにぶつからない）。

---

## 波1

### Task 1: `lib/rules.js`（決まりと計算）

**Files:**
- Create: `templates/shift-privacy/rules.js`（コピー: `content/project-templates/shift/lib/rules.js`、`templates/shift-app-answer/lib/rules.js`）
- Create: `tests/unit/templates/shift-rules.test.ts`
- Modify: `tests/unit/project/templates.test.ts`（`LIB_FILES` に `"rules.js"` を足すだけ）

**Interfaces:**
- Produces（`rules.js`。import なし・`// @ts-check`・JSDoc で型）:
  - 型: `Period = { id: string, start: string, end: string, deadline: string }`、`Me = { role: "manager"|"member", staffId: string|null }`、`RuleRow = { staffId: string, date: string, start?: string, end?: string, status: "active"|"cut", edited: boolean }`、`Required = { weekdays: number[], dates: { date: string, required: number }[] }`、`Verdict = { ok: boolean, reason: string }`（ok のとき reason は `""`）。
  - `todayJst(now = new Date()): string`、`weekdayOf(date): "日"|"月"|"火"|"水"|"木"|"金"|"土"`、`daysBetween(start, end): string[]`、`isTimeOk(time, isEnd): boolean`、`periodOf(periods, date): Period|null`、`isEntryOpen(periods, date, today): boolean`、`canChangeShift(me, row, periods, today): Verdict`、`canAddShift(me, row, periods, today, dayRows): Verdict`、`requiredFor(required, date): number`、`summarizeDays(period, shifts, required): { date, required, count, diff }[]`（設計書 §5）。
  - 追加（§14 で分け方は任せる、の範囲）: `REASONS`（下の文の定数。キー `managerOnly`・`noName`・`notMine`・`past`・`noPeriod`・`pastDeadline`・`dayLocked`・`editedCancel`・`duplicate`・`dayFull`）、`managerOnly(me): Verdict`、`periodProblem(periods, p: { start, end, deadline }, ignoreId?: string): string`（`""` で問題なし。順に「はじめ・おわり・しめきりを入れてください」「おわりは、はじめと同じ日か後にしてください」「期間は31日までにしてください」「ほかの期間と重なっています」）。
- 文は設計書 §5 の理由の表と1字も同じ。スタッフが `cut` の行を取り消そうとしたときは `REASONS.dayLocked`（「この日は、店長が決めています」）。

- [ ] **Step 1: 失敗するテストを書く**（`shift-rules.test.ts`。`today = "2027-01-04"`、期間 `P = { id: "p1", start: "2027-01-01", end: "2027-01-14", deadline: "2027-01-05" }`、`me = { role: "member", staffId: "s1" }`）
  - `todayJst(new Date("2027-01-04T14:59:59Z")) === "2027-01-04"`、`todayJst(new Date("2027-01-04T15:00:00Z")) === "2027-01-05"`。
  - `weekdayOf("2027-01-01") === "金"`、`weekdayOf("2027-01-04") === "月"`。`daysBetween("2026-12-30","2027-01-02")` が4つで両端をふくむ。`daysBetween("2027-02-27","2027-03-01")` が3つ。
  - `isTimeOk`: `"09:00"`・`"09:30"` は true、`"09:15"`・`"23:59"`・`"9:00"`・`""` は false、`"24:00"` は `isEnd` のときだけ true。
  - `isEntryOpen([P], "2027-01-04", today)` true、`("2027-01-03")` false（過去）、`("2027-01-15")` false（期間外）、`today="2027-01-06"` で false（しめきり後）、しめきり当日 `today="2027-01-05"` で true。
  - 理由の順（`it.each` のケース表、§5 の表の順に並べる）: 店長は期間外・過去・しめきり後でも `canChangeShift` ok。名前なし（`staffId: null`）+ 他人の行 + 過去 → `REASONS.noName`。他人の行 + 過去 → `notMine`。過去 + 期間外 → `past`。期間外 → `noPeriod`。しめきり後 → `pastDeadline`。`edited: true` の取り消し → `editedCancel`。`cut` の取り消し → `dayLocked`。
  - `canAddShift`: その日に `cut` か `edited` の行 → `dayLocked`（期間内・しめきり前でも）。同じ `(start,end)` の行 → `duplicate`。4行ある → `dayFull`（店長にも当てる）。店長は `dayLocked` を受けない。
  - `managerOnly({ role: "member", staffId: "s1" }).reason === "これは店長だけができます"`。
  - `requiredFor({ weekdays: [1,2,1,1,1,1,1], dates: [{ date: "2027-01-04", required: 3 }] }, "2027-01-04") === 3`、`"2027-01-11"`（月）で 2。
  - `summarizeDays(P, shifts, req)`: 14日ぶん。同じ人の時間が重なる2行は `count` 1。`cut` は数えない。だれもいない日は `count: 0, diff: -1`。
  - `periodProblem`: 32日 → 「期間は31日までにしてください」、端が1日でも重なる → 「ほかの期間と重なっています」、`ignoreId` の期間とは重なってよい。
- [ ] **Step 2:** `npx vitest run tests/unit/templates/shift-rules.test.ts` → FAIL（モジュールが無い）。
- [ ] **Step 3:** `rules.js` を書く。日付は `"YYYY-MM-DD"` の文字と `Date.UTC` で計算（端末のタイムゾーンに左右されない）。`todayJst` は `now.getTime() + 9時間` を UTC で読む。3か所へコピーし、`LIB_FILES` に `"rules.js"` を足す。
- [ ] **Step 4:** `npx vitest run tests/unit/templates/shift-rules.test.ts tests/unit/project/templates.test.ts` → PASS。`npx tsc --noEmit` → エラーなし。
- [ ] **Step 5:** コミット（`シフト: 決まりと計算の部品 rules.js を足す`）。

### Task 2: SQL（schema.sql・upgrade-002・verify-002）と本物の SQL のテスト

**Files:**
- Modify: `templates/shift-privacy/schema.sql`（最後の形に書き直す。頭に §4 の決まりのコメント）
- Create: `templates/shift-privacy/upgrade-002-requests.sql`、`templates/shift-privacy/verify-002.sql`
- Create: `tests/fixtures/shift-schema-v1.sql`（`git show origin/main:templates/shift-privacy/schema.sql` そのまま。版1）
- Create: `tests/db/shift-harness.ts`、`tests/db/shift-schema.test.ts`

**Interfaces:**
- Produces（SQL。名前は設計書 §2・§3 のまま）:
  - 表: `shifts` に `status`・`edited`、検査 `shifts_time_format`・`shifts_time_order`、索引 `shifts_no_duplicate`（unique）・`shifts_by_day`。新しい表 `staff_links`・`claim_blocks`・`shift_periods`（`shift_periods_range`・`shift_periods_no_overlap`）・`required_weekdays`・`required_dates`。
  - `private.today_jst()`・`private.my_staff_id(uuid)`・`private.entry_open(uuid, date)`・`private.day_locked(uuid, date)`・`private.day_rows(uuid, date)`・`private.can_change_shift(uuid, uuid, date, text, boolean)`。
  - RPC: `public.get_me(p_workspace uuid) → jsonb {role, staff_id, schema_version: 2}`、`public.list_claims(p_workspace uuid) → table(staff_id uuid, mine boolean)`、`public.claim_staff(p_staff uuid)`、`public.release_staff(p_staff uuid)`。断る文は §3 の文と1字も同じ。
  - トリガー `shifts_guard`（before update）。
  - ポリシーは §3 の表。名前は今の名前（`staff_select`・`shifts_insert`…）、新しい表は `表名_操作`（`shift_periods_select` など）。`members_select` は「自分の行、または店長」。
- 決めたこと（設計書にない細部）:
  - `create schema if not exists extensions;` を `create extension if not exists btree_gist with schema extensions;` の前に置く（PGlite で流すため。Supabase では何もしない）。
  - `claim_staff` は `staff_links` への insert で `unique_violation` を受けたら「その名前は、ほかの人がえらんでいます」で投げる（同時にえらんだとき 23505 の別の文が出ないように。Review Focus 3）。
  - `verify-002.sql` は `begin;` … `rollback;`。中で `auth.users (id)` に仮の uuid を入れ、`set local role authenticated` と、`request.jwt.claim.sub` と `request.jwt.claims`（`{"sub": …}`）の**両方**を `set_config(…, true)` でなりかわる。§12 の15項目のうち SQL で見られるもの（1〜13・15。14 は時間の検査）を確かめ、合わなければ `raise exception '確かめ NG: <項目>'`。最後に `raise notice '確かめ OK'`。
  - upgrade の最初の調べのメッセージ: 種類ごとの件数と、行を見つける `select` を1つずつ（§4-1）。最後の自分の確かめが通ったら `raise notice` で「まだ名前をえらんでいない人数」（`staff` のうち `staff_links` の無い行の数）を出す（§4-7）。

- [ ] **Step 1: ハーネスを書く**（`shift-harness.ts`）: `createShiftDb(from: "fresh" | "v1"): Promise<ShiftDb>`。`PGlite.create({ extensions: { btree_gist } })`（`@electric-sql/pglite/contrib/btree_gist`）→ `tests/db/auth-shim.sql` → `schema.sql` か `shift-schema-v1.sql`。`ShiftDb = { db, asUser(id), reset(), run(sqlFile) , addUser(id) }`（`asUser` は `tests/db/harness.ts` の `switchRole` と同じ形）。
- [ ] **Step 2: 失敗するテストを書く**（`shift-schema.test.ts`。日付は `private.today_jst()` からの相対で作る。店長 M、スタッフ S1（名前 A をえらぶ）・S2（名前 B）、別の職場の O）
  - 新しい表を入れた9つの表すべてで `pg_class.relrowsecurity = true`。`has_table_privilege('anon', 'public.shift_periods', 'select') = false`、`has_table_privilege('authenticated', 'public.staff_links', 'select') = false`。
  - S1: しめきり前の期間の、あしたの自分の行を insert → 通る。B の staff_id → `42501`。しめきりがきのうの期間 → `42501`。期間外の日 → `42501`。きのう → `42501`。`09:15` → `23514`。`17:00`〜`09:00` → `23514`。終了 `24:00` → 通る。開始 `24:00` → `23514`。同じ行2回目 → `23505`。同じ日5行目 → `42501`。
  - M が S1 の行を `status='cut'` → S1 が同じ日に insert → `42501`。S2 の select にその行が出ない。S1 には出る。
  - M が `start_time` を変える → `edited = true`。続けて `edited = false` に update → true のまま。`date` を変える → 例外。S1 が edited の行を delete → 0 行。S1 の update → 0 行。
  - S1: `select * from staff_links` → `42501`。`release_staff` → 「これは店長だけができます」。`private.day_locked(<B>, 日)` は B の日が locked でも false、`private.day_rows(<B>, 日)` は 99。`shift_periods`・`required_weekdays`・`required_dates`・`staff` への insert → `42501`。`workspace_members` の select は自分の1行だけ。
  - O: 店長 M の職場の `shifts`・`staff`・`shift_periods` が0行。`get_me(M の職場)` → 例外。
  - `claim_staff`: S2 が A → 「その名前は、ほかの人がえらんでいます」。S1 が2つめ → 「もう自分の名前をえらんでいます」。無い id と別の職場の staff id → どちらも「その名前は、えらべません。店長に聞いてください」。M が `release_staff(A)` のあと S1 が A → 「その名前は、えらべません。店長に聞いてください」。`list_claims` は `staff_id`・`mine` の2列だけ。
  - `shift_periods`: 重なる期間 → `23P01`。32日 → `23514`。`get_me` → `{"role":"member","staff_id":<A>,"schema_version":2}`。
  - upgrade: v1 + きれいなデータ（スタッフ2・シフト3）→ upgrade-002 → 行の数と暗号文が同じ、`status='active'`・`edited=false`。もう一度流す → 例外なし。前もって作った `create policy extra_open on shifts for insert with check (true)` が消えている。
  - upgrade が止まる: v1 に (a) 同じ4つの値の行、(b) `09:15`、(c) `23:59`、(d) `22:00`〜`05:00`、(e) 空の時間、を1つずつ入れる → それぞれ例外で、メッセージに件数が入る。そのあと `shifts` に `status` の列が無い（何も変わっていない）。
  - 同じ形: fresh と「v1 + upgrade」の2つで、`pg_policies`（表・名前・cmd・roles・qual・with_check）、`public`・`private` の関数（名前・`prosrc`・`prosecdef`・`proconfig`）、制約の名前、`pg_indexes` の `indexdef`、トリガーの名前、`anon`・`authenticated` の表の権限、が同じ。
  - 2回流せる（文字の検査）: upgrade の `create (table|index|unique index|schema|extension)` はどれも `if not exists`。`create function` は全部 `create or replace function`。`create trigger X` の前に `drop trigger if exists X`。`add constraint X` の前に `drop constraint if exists X`。`pg_policies` を回して落とすループがある。`service_role` の文字が無い。
  - verify-002: fresh と upgrade 後で例外なし。`shifts_delete` を `using (true)` に作り直した DB では例外（「確かめ NG」をふくむ）。
- [ ] **Step 3:** `npx vitest run tests/db/shift-schema.test.ts` → FAIL。
- [ ] **Step 4:** 3つの SQL を書く。schema.sql と upgrade は同じ関数の本文を持つ（書き方だけ `create`/`create or replace` がちがってよい）。
- [ ] **Step 5:** `npx vitest run tests/db/shift-schema.test.ts tests/db` → PASS（ほかの DB テストもこわさない）。`npx tsc --noEmit`。
- [ ] **Step 6:** コミット（`シフト: 希望・期間・人数の schema と upgrade-002・確かめの SQL`）。

### Task 3: `lib/supabase-backend.js`（新しい約束）

**Files:**
- Modify: `templates/shift-privacy/supabase-backend.js`（コピー: ひな形と答えの `lib/supabase-backend.js`）
- Modify: `tests/unit/templates/shift-privacy-supabase.test.ts`（偽の client に `update`・`delete`・`gte`・`lte`・`order`・`range` を足す。`putShift` の upsert のテストを insert に直す）

**Interfaces:**
- Consumes: タスク2 の表・列・RPC の名前（`shift_periods(start_date,end_date,deadline)`・`required_weekdays(weekday,required)`・`required_dates(date,required)`・`get_me`・`list_claims`・`claim_staff`・`release_staff`）。
- Produces（設計書 §5「バックエンドの約束」の名前と戻り値のまま）: `listShifts(from?, to?)`・`putShift(row)`（insert）・`getMe()`・`setTrialRole()`（「お試しモードだけで使えます」を投げる）・`listClaims()`・`claimStaff(staffId)`・`releaseStaff(staffId)`・`deleteShift(id)`・`setShiftStatus(id, status)`・`setShiftTime(id, start, end)`・`listPeriods()`・`putPeriod(p)`・`setPeriodDeadline(id, deadline)`・`deletePeriod(id)`・`getRequired(from, to)`・`putWeekdayRequired(weekday, required)`・`putDateRequired(date, required)`・`deleteDateRequired(date)`。
  - `MESSAGES` を export: `old`「データベースの準備が古いです。Yuki に知らせてください」、`denied`「しめきりを過ぎているか、受付の期間の外か、自分のシフトではありません」、`duplicate`「同じシフトが、もう入っています」、`overlap`「ほかの期間と重なっています」、`shape`「入れた値の形がちがいます」。
- 決めたこと: 「0行なら `denied` で投げる」は §5 の3つ（`deleteShift`・`setShiftStatus`・`setShiftTime`）に加えて `setPeriodDeadline`・`deletePeriod` にも当てる（断られたのに成功に見える、を防ぐ）。`deleteDateRequired` は0行でも投げない（「戻す」を何度押してもよい）。`now()` は持たない（store は端末の時計を使う）。

- [ ] **Step 1: 失敗するテストを書く**
  - `putShift` が `shifts` に `insert`（upsert でない）。列は `id, workspace_id, staff_id, date, start_time, end_time`。
  - `listShifts("2027-01-01","2027-01-14")` が `gte("date",…)`・`lte("date",…)` を呼び、`status`・`edited` を返す。引数なしは `gte`/`lte` を呼ばない。偽の client が 1000 行・1000 行・5 行を返すとき、`range(0,999)`・`range(1000,1999)`・`range(2000,2999)` の3回で 2005 行。
  - `deleteShift`・`setShiftStatus`・`setShiftTime`・`setPeriodDeadline`・`deletePeriod` は `.select("id")` を付け、0 行なら `MESSAGES.denied`。`deleteDateRequired` は0行で投げない。
  - エラーの言いかえ: code `42501` → `denied`、`23505` → `duplicate`、`23P01` → `overlap`、`23514` → `shape`、rpc の `PGRST202` → `old`、code `P0001` の日本語の message（「その名前は、ほかの人がえらんでいます」）→ そのまま。
  - `getMe`: 職場 id が null なら rpc を呼ばずに `{ role: "manager", staffId: null, trial: false }`。`schema_version: 1` → `old`。`{ role: "member", staff_id: "s", schema_version: 2 }` → `{ role: "member", staffId: "s", trial: false }`。
  - `getRequired`: 曜日の行が `[{weekday:1,required:2}]` だけなら `weekdays` は `[1,2,1,1,1,1,1]`。
  - `setTrialRole("member")` → 「お試しモードだけで使えます」。
- [ ] **Step 2:** `npx vitest run tests/unit/templates/shift-privacy-supabase.test.ts` → FAIL。
- [ ] **Step 3:** 実装。`unwrap(result, what)` に code の表を足す。3か所へコピー。
- [ ] **Step 4:** 同じテストと `tests/unit/project/templates.test.ts` → PASS。`npx tsc --noEmit`。
- [ ] **Step 5:** コミット（`シフト: Supabase の保存先を新しい約束にする`）。

### Task 4: 「部品を新しくする」ボタン

**Files:**
- Create: `src/lib/project/lib-update.ts`、`tests/unit/project/lib-update.test.ts`
- Modify: `src/app/development/project/actions.ts`（処理を1つ足す）、`src/app/development/project/page.tsx`、`src/app/development/project/project-editor.tsx`、`tests/unit/project/actions.test.ts`、`tests/unit/project-editor.test.tsx`

**Interfaces:**
- Produces:
  - `libUpdateNeeded(files: ProjectFiles, template: ProjectFiles): boolean` … `template` の `lib/` で始まるパスのどれかが `files` に無いか、中身がちがえば true。
  - `withTemplateLib(files: ProjectFiles, template: ProjectFiles): ProjectFiles` … `files` の写しに、`template` の `lib/*` を上書きしたもの。ほかのパス（`app.js` など、学習者が足した `lib/other.js` も）は同じ文字のまま。
  - `refreshProjectLib(files: ProjectFiles, baseUpdatedAt: string): Promise<RefreshProjectLibResult>`、`RefreshProjectLibResult = { ok: true; files: ProjectFiles; versionId: string | null; updatedAt: string } | Fail`。
  - `ProjectActions` に `refreshProjectLib`。`ProjectEditor` の props に `libOutdated?: boolean`（既定 false）。
- 決めたこと: サーバーは**画面が送った今の中身**（未保存の編集をふくむ）に `withTemplateLib` を当て、`writeVersion` で書きかけと版を1回で書く（ひとこと「部品を新しくする」。今日の保存の数に入る。「版に戻す」で元に戻せる）。`guideTemplateOf(files) !== "shift"` なら「このプロジェクトには部品（lib/）がありません」。もう新しければ書かずに `{ ok: true, files, versionId: null, updatedAt: baseUpdatedAt }`。ボタンは保存の欄に置き、`libOutdated` のときだけ出す（`page.tsx` が `guideTemplateOf` と `libUpdateNeeded(project.files, loadProjectTemplate("shift"))` で決める）。説明の文「lib/ の中だけを、新しい部品に入れかえます。app.js・index.html・style.css・config.js は変わりません」。成功で「部品を新しくしました（版にも残しました）」と出し、ボタンを隠す。

- [ ] **Step 1: 失敗するテストを書く**
  - `lib-update.test.ts`: 古い `lib/store.js`・`lib/rules.js` なし → `libUpdateNeeded` true。`withTemplateLib` のあと false。`app.js`・`index.html`・`style.css`・`config.js`・`lib/mine.js` は `toBe` で同じ文字。2回当てても `toEqual` で同じ。
  - `actions.test.ts`（今の fakeDb を使う）: 古い lib のプロジェクトで `refreshProjectLib(画面の中身, base)` → `ok: true`、返る `files["lib/rules.js"]` がひな形と同じ、`files["app.js"]` が**画面が送った未保存の文字**、版が1つ増えてひとことが「部品を新しくする」。2回目（新しい base で）→ `versionId: null`、版は増えない。`lib/store.js` の無いプロジェクト → 断る・何も書かない。ログインなし・基礎期・古い base → 今の他の処理と同じ文で断る。
  - `project-editor.test.tsx`: `libOutdated` なしでボタンが無い。`libOutdated` ありで「部品を新しくする」が出て、押すと `actions.refreshProjectLib` が1回呼ばれ、ボタンが消え、メッセージが出る。
- [ ] **Step 2:** `npx vitest run tests/unit/project/lib-update.test.ts tests/unit/project/actions.test.ts tests/unit/project-editor.test.tsx` → FAIL。
- [ ] **Step 3:** 実装（`node_modules/next/dist/docs/` で Server Actions を確かめてから）。
- [ ] **Step 4:** 同じテスト → PASS。`npx tsc --noEmit`。
- [ ] **Step 5:** コミット（`開発: 「部品を新しくする」ボタンで lib/ だけを入れかえる`）。

---

## 波2

### Task 5: `lib/local-backend.js` と `memory-backend.js`（お試しの決まり）

**Files:**
- Modify: `templates/shift-privacy/local-backend.js`（コピー: ひな形と答えの `lib/local-backend.js`）、`templates/shift-privacy/memory-backend.js`（コピーしない）
- Create: `tests/unit/templates/shift-privacy-local.test.ts`
- Modify: `tests/browser/project-preview.spec.ts`（`lib/memory-backend.js` を配るテストに `lib/local-backend.js`・`lib/rules.js` も足す）

**Interfaces:**
- Consumes: タスク1 の `rules.js` のすべて。
- Produces:
  - `createLocalBackend(storage, prefix = "shift-privacy:", options = {})`、`options.now?: () => Date`。設計書 §5 のメソッドすべて（`setTrialRole` をふくむ）と、追加の `now(): Date`（`options.now ?? (() => new Date())` を呼ぶ）。`getMe()` は `{ role, staffId, trial: true }`。
  - キー `${prefix}extra` = `{ role, myStaffId, periods, required: { weekdays: number[7], dates } }`。無ければ `{ role: "manager", myStaffId: null, periods: [], required: { weekdays: [1,1,1,1,1,1,1], dates: [] } }`。
  - `createMemoryBackend({ role = "manager", staffId = null, now } = {})` … Map の Storage の上の `createLocalBackend`（決まりを1か所にする）。`role`・`staffId` は最初の `extra` に入れる。テストから変えるため `setTrialRole` とは別に `__setMe(role, staffId)` を持つ。
- 決めたこと: 書きこみは `rules.js` で検査して、断る文は §5 の表の文（`REASONS`）か `periodProblem` の文か「時間は30分きざみで入れてください（例: 09:00、09:30）」。`putShift` は `canAddShift`（その人のその日の行を `dayRows` に）。`deleteShift` は `canChangeShift`。`setShiftStatus`・`setShiftTime`・`putPeriod`・`setPeriodDeadline`・`deletePeriod`・`put…Required`・`deleteDateRequired`・`releaseStaff` は `managerOnly`。`claimStaff` はお試しでは無い id で「その名前は、えらべません。店長に聞いてください」、もう名前があれば「もう自分の名前をえらんでいます」。`setTrialRole` は `"manager"`・`"member"` 以外で Error、どちらでも `myStaffId = null`。古い行（`status` なし）は `status: "active", edited: false` として返し、検査しない。

- [ ] **Step 1: 失敗するテストを書く**（`now` は `() => new Date("2027-01-04T03:00:00Z")`、日本の今日は 2027-01-04）
  - 前の形のデータ（`${prefix}shifts` に `status` の無い行・重なった行・`09:15`・`22:00`〜`05:00`）をそのまま読み、`status: "active"`・`edited: false` が付く。
  - `replaceAll` のあと `extra`（役・期間）が残る。
  - `setTrialRole("member")` と `setTrialRole("manager")` のどちらのあとも `getMe().staffId === null`。`setTrialRole("boss")` → Error。
  - `setShiftTime` のあと、その行の `edited === true`。スタッフの `setShiftTime` → 「これは店長だけができます」。
  - スタッフ（名前 s1 をえらんだ）: しめきり前の期間のあしたに `putShift` → 通る。他人の staffId → 「自分のシフトではありません」。きのう → 「過ぎた日は、入れられません」。しめきり後 → 「しめきりを過ぎています」。`09:15` → 30分きざみの文。
  - `putPeriod`: 32日・重なり → `periodProblem` の文。
  - `listShifts("2027-01-05","2027-01-06")` は範囲の行だけを日付・開始の順で。引数なしは全部。
  - `createMemoryBackend({ role: "member", staffId: "s1" }).getMe()` → `{ role: "member", staffId: "s1", trial: true }`。`createMemoryBackend()` は店長。
- [ ] **Step 2:** `npx vitest run tests/unit/templates/shift-privacy-local.test.ts` → FAIL。
- [ ] **Step 3:** 実装。local-backend を2か所へコピー。
- [ ] **Step 4:** `npx vitest run tests/unit/templates tests/unit/project/templates.test.ts` → PASS（今の store のテストもこわさない）。`npx playwright test tests/browser/project-preview.spec.ts --trace off` → PASS。`npx tsc --noEmit`。
- [ ] **Step 5:** コミット（`シフト: お試しの保存先に、役・期間・人数と同じ決まりを足す`）。

### Task 6: fake-supabase の拡張

**Files:**
- Modify: `tests/helpers/fake-supabase.mjs`
- Create: `tests/helpers/fake-supabase.d.mts`（Node のテストから型つきで import するため）、`tests/unit/templates/fake-supabase.test.ts`

**Interfaces:**
- Consumes: タスク2 の表・列・ポリシー・RPC・文・エラーの code（SQL と同じにする。SQL のファイルを読んで合わせる）。
- Produces:
  - 新しい表5つ、`shifts.status`・`edited`、§3 のポリシー（`members_select` のせばめもふくむ）、`shifts_guard`、`shifts_no_duplicate`（23505）、期間の重なり（23P01）・31日（23514）、時間の検査（23514）、RPC `get_me`・`list_claims`・`claim_staff`・`release_staff`（文は SQL と同じ）、助けの関数の「呼んだ人の確かめ」、`claim_blocks`。
  - クエリ: update・delete は `.select()` のとき変わった行を返し、断ったら0行（エラーなし）。`range(from, to)`。`upsert(rows, { onConflict })`。エラーに `code`。
  - 利用者: 今の2人に `staff2@example.test`（id `…b003`）と `outsider@example.test`（id `…c004`）を足す（パスワードは同じ）。
  - export `fakeControl = { addMember(email, workspaceId, role?), reset(), dump(), setNow(iso: string | null), signInAs(email) }`。`window.__fakeSupabase*` も今のまま残し、`__fakeSupabaseSetNow` を足す。時計は `db.now`（null なら `Date.now()`）で、日本の今日は rules.js と同じ計算。
- [ ] **Step 1: 失敗するテストを書く**（`fake-supabase.test.ts`。Node では localStorage が無いのでメモリに入る。各テストの前に `fakeControl.reset()`）
  - 店長が `create_workspace` → `get_me` が `schema_version: 2`・`role: "manager"`・`staff_id: null`。
  - スタッフ（`addMember`）: `staff` への insert → 42501。`claim_staff` → `get_me` の `staff_id` が入る。他人の staff_id で shifts の insert → 42501。`select` の `workspace_members` は自分の1行。
  - 店長の `update(...).eq("id",x).select("id")` が1行、スタッフの同じ update は0行でエラーなし。
  - `setNow` でしめきりの次の日にすると、スタッフの insert が 42501。
  - 無い rpc → `PGRST202`（今のまま）。
- [ ] **Step 2:** `npx vitest run tests/unit/templates/fake-supabase.test.ts` → FAIL。
- [ ] **Step 3:** 実装。
- [ ] **Step 4:** 同じテスト → PASS。今のブラウザのテストがまだ通ること: `npx playwright test tests/browser/shift-supabase-flow.spec.ts --trace off` → PASS（スタッフはスタッフを足さない流れなので、この時点でも通る）。`npx tsc --noEmit`。
- [ ] **Step 5:** コミット（`テスト: 偽の Supabase に、希望・期間・人数の決まりを足す`）。

---

## 波3

### Task 7: `lib/store.js`（学習者が呼ぶ部品）

**Files:**
- Modify: `templates/shift-privacy/store.js`（コピー: ひな形と答えの `lib/store.js`）
- Modify: `tests/unit/templates/shift-privacy-store.test.ts`（`listStaffNames` の形の2か所を `claimed`・`mine` 入りに直すだけ）
- Create: `tests/unit/templates/shift-privacy-requests.test.ts`
- Modify: `templates/shift-privacy/demo/app.js`（新しい約束で動く最小の直し。時間を30分きざみに）

**Interfaces:**
- Consumes: タスク1 の `rules.js`、タスク5 の backend の約束と `now()`（無い backend では `new Date()`）。
- Produces（設計書 §5「lib/store.js」の表の名前・引数・戻り値・文のまま）: 変える `addStaff`（同じ名前を断る）・`listStaffNames`（`claimed`・`mine`）・`addShift`（`cut` の同じ行は `setShiftStatus(id,"active")` で戻す・30分・`00:00`→`24:00`）。新しい `getMe`・`setTrialRole`・`claimStaff`・`listPeriods`・`addPeriod`・`setPeriodDeadline`・`addMyShift`・`listMyShifts`・`cancelMyShift`・`getEntryStatus`・`setWeekdayRequired`・`setDayRequired`・`clearDayRequired`・`listDayBoard`・`listAllShifts`・`cutShift`・`changeShiftTime`・`restoreShift`・`deleteShift`・`releaseStaff`・`deletePeriod`。
  - `listPeriods` の `label` の形 `"1/1(金)〜1/14(木) しめきり 12/25"`、`listMyShifts` の `label` `"1/5(火) 09:00〜17:00"`、`listAllShifts` の `label` `"1/5(火) 09:00〜17:00 さとう"`、`listDayBoard` の `label` `"1/5(火)"`・`who` `"さとう 09:00〜17:00、たなか 13:00〜18:00"`・`shortText` `"-1"`/`""`。
  - store が先に断る文は §5「メッセージ」の文と1字も同じ。`periodId` が空・見つからない →「期間をえらんでください」。`key` が無い →「鍵（key）を渡してください」。曜日の select の文字（`"日"`〜`"土"`）を受ける。人数は `"0"`〜`"99"` の文字（`"1.5"`・`"abc"`・`""` は「ひとケタか2ケタの数を入れてください」）。
- 決めたこと: 表示と「今日」には `backend.now ? backend.now() : new Date()` を使う（`listPeriods` の並び、`open`、`canCancel`）。**日付・しめきりでは先に断らない**（§5「先の検査」）。時間を受け取る部品（`addShift`・`addMyShift`・`changeShiftTime`）は全部、30分きざみの検査と終了 `"00:00"` → `"24:00"` を同じ1つの内部の関数で行う。

- [ ] **Step 1: 失敗するテストを書く**（memory-backend、`now` は 2027-01-04 の日本時間。名前は「さとう」「たなか」）
  - 形と並び: `listPeriods` は「まだ終わっていない期間をはじめの早い順」→「終わった期間を新しい順」。`listMyShifts` は日付・開始の順、名前なしなら `[]`、`note` の3通り（`""`・「店長が外しました」・「店長が時間を変えました」）、`canCancel` は `edited` の行で false。
  - 全体表: 期間の全部の日が出る。同じ人の時間が重なる2行で `count: 1`・`who` に2回。外した行は数えない。時間を変えた行は新しい時間で出る。だれもいない日は `diff: -1, short: true, shortText: "-1"`。足りている日は `shortText: ""`。読めない名前は「（読めない名前）」。
  - `getEntryStatus`: スタッフでしめきり前 → `open: true, text: "1/5〜1/18 分は 1/5 まで"` の形。しめきり後 → `open: false, text: "しめきりました"`。終わった期間 → 「この期間は、もう終わっています」。店長はしめきり後でも `open: true`。
  - 店長が `cutShift` した行と同じものを `addShift` → 行は増えず `status: "active"` に戻る。終了 `"00:00"` → `"24:00"`。`09:15` → 30分きざみの文。
  - `addStaff` に `" さとう "` を2回 → 2回目「同じ名前の人が、もういます。見分けられる名前にしてください」。
  - `setWeekdayRequired(backend, "月", "2")` のあと、その月曜の1人の日が `-1`。`"1.5"` → 人数の文。`setDayRequired` → その日だけ `special: true`。`clearDayRequired` で戻る。
  - `addMyShift(backend, "", …)` と `listDayBoard(backend, key, "none")` → 「期間をえらんでください」（Review Focus 5）。`listDayBoard(backend, undefined, id)` → 「鍵（key）を渡してください」。`addMyShift` に期間外の日付 → 「表示している期間（1/5〜1/18）の日付を入れてください」の形。
  - **時計で先に断らない**（Review Focus 1）: `now()` が1年先を返し、`putShift` を記録するだけの差しかえの backend で、期間内の日の `addMyShift` が `putShift` まで届く。
  - **古い行**（Review Focus 2）: `status` の無い行・`09:15`・終了が開始より前の行を Storage に入れた local-backend で、`listDayBoard`・`listMyShifts`・`listAllShifts` が例外を出さない。
  - 前からの部品: `addShift(backend, { staffId, date, start, end })` と `backend.listShifts()`（引数なし）が前と同じに動く（ステップ5のコード）。
- [ ] **Step 2:** `npx vitest run tests/unit/templates/shift-privacy-requests.test.ts` → FAIL。
- [ ] **Step 3:** 実装。3か所へコピー。demo を直す。
- [ ] **Step 4:** `npx vitest run tests/unit/templates tests/unit/project/templates.test.ts` → PASS。`npm run -s templates:check` → PASS（demo）。`npx tsc --noEmit`。
- [ ] **Step 5:** コミット（`シフト: 希望・期間・全体表・削るの部品を store.js に足す`）。

### Task 8: 権限のケース表を3つに流す（ずれを見つける）

**Files:**
- Create: `tests/helpers/shift-permission-cases.ts`、`tests/unit/templates/shift-permission-parity.test.ts`、`tests/db/shift-permission-parity.test.ts`

**Interfaces:**
- Consumes: タスク1 の `REASONS`、タスク2 の `createShiftDb`、タスク3 の `createSupabaseBackend`、タスク5 の `createMemoryBackend`、タスク6 の `createClient`・`fakeControl`。
- Produces: `PermissionCase = { name: string, actor: "manager" | "staffA" | "staffB", op: "add" | "cancel" | "cut" | "time" | "period" | "required", setup: Setup, target: { staff: "A" | "B", dayOffset: number, start?: string, end?: string }, expect: "allow" | "deny" }`、`Setup = { periods: { startOffset, endOffset, deadlineOffset }[], rows: { staff, dayOffset, start, end, status, edited }[] }`。日付はどれも「日本の今日」からの日数。`CASES: PermissionCase[]`（設計書 §13「rules.js」の組み合わせ: 役 × 自分か他人か × 期間の中・外 × しめきりの前後 × 過去の日 × 外された日・時間を変えられた日 × 同じシフト・4つめ × 取り消すときの `edited`。30件以上）。
- 決めたこと: 3つの実行先（memory-backend、supabase-backend + fake-supabase、PGlite の schema.sql）で、**通す・断るだけ**をくらべる（文はくらべない）。memory と fake は Node のテスト、PGlite は `tests/db` に置く。今日は実行のはじめに1回だけ `todayJst()` で決め、memory の `now` と fake の `setNow` に同じ時刻を入れる。

- [ ] **Step 1:** ケース表と2つのテストを書く（`it.each(CASES)` で、`expect` と実際が同じ）。
- [ ] **Step 2:** `npx vitest run tests/unit/templates/shift-permission-parity.test.ts tests/db/shift-permission-parity.test.ts` を走らせる。ずれが出たら、SQL（タスク2）を正として rules.js・local-backend・fake を直す（直したらそれぞれのコピーとテストも）。
- [ ] **Step 3:** 全部 PASS。`npx tsc --noEmit`。
- [ ] **Step 4:** コミット（`テスト: 権限のケース表を、お試し・偽の Supabase・本物の SQL でくらべる`）。

---

## 波4

### Task 9: 答えのアプリとブラウザのテスト

**Files:**
- Modify: `templates/shift-app-answer/app.js`、`index.html`、`style.css`
- Modify: `tests/unit/project/templates.test.ts`（`describe("メンター用の答え（templates/shift-app-answer）")` の中だけ）
- Modify: `tests/browser/project-template.spec.ts`、`tests/browser/shift-supabase-flow.spec.ts`

**Interfaces:**
- Consumes: タスク7 の store の部品すべて（「もっとやるなら」の4つは使わない）、タスク6 の偽の利用者と `__fakeSupabaseSetNow`・`__fakeSupabaseAddMember`。
- Produces（要素の id。タスク10 のヒントの例に使ってよい）: 区切り `tab-me`・`tab-all`・`tab-manager`、`me-section`・`all-section`・`manager-section`（ステップ5までの id はこの中にそのまま）。お試し `trial-row`・`trial-role`（option の value は `manager`・`member`）・`trial-role-button`。期間 `period-select`・`period-button`・`period-empty`。名前 `claim-box`・`claim-select`・`claim-button`・`claim-empty`。わたし `entry-status`・`entry-box`・`my-date`・`my-start`・`my-end`・`my-button`・`my-list`・`my-empty`・`cancel-select`・`cancel-button`。みんな `board-table`。店長 `period-start`・`period-end`・`period-deadline`・`period-add-button`・`deadline-date`・`deadline-button`・`weekday-select`・`weekday-required`・`weekday-button`・`day-date`・`day-required`・`day-button`・`day-clear-button`・`trim-select`・`cut-button`・`trim-start`・`trim-end`・`time-button`。
- 決めたこと: `#shift-table` は `listAllShifts` の表示中の期間で、列は「シフト（`label`）」「状態（`note`）」の2つ。時間の欄はすべて `step="1800"`。新しい処理は §10 の12個（`onTrialRole`…`onChangeTime`）で、全部 `return guarded(` を通す。`getMe` は `openMain` で呼ぶ。しめきり後は `entry-box` を `hidden`（`disabled` にしない）。

- [ ] **Step 1: 失敗するテストを書く**
  - `templates.test.ts`（答え）: `guarded` を通す一覧に12個を足す。`app.js` が `getMe(`・`claimStaff(`・`addPeriod(`・`addMyShift(`・`listMyShifts(`・`cancelMyShift(`・`getEntryStatus(`・`listDayBoard(`・`listAllShifts(`・`cutShift(`・`changeShiftTime(`・`setWeekdayRequired(` を呼ぶ。**import した名前と同じ名前を `function`・`const`・`let` で宣言していない**（import の `{ }` の名前を集めてくらべる）。
  - `project-template.spec.ts`（お試し、§13「ブラウザ」の流れ）: 店長で名前を2人足す → 期間（あしたから14日、しめきり あした）→ スタッフに切りかえ → 名前をえらぶ → あさってに入れる → 「みんな」でその日は不足が空、ほかの日に赤の `-1` → 店長でしめきりがきのうの2つめの期間 → スタッフでその期間を表示すると `#entry-box` が隠れ「しめきりました」、ほかのボタンを押したあとも隠れたまま → 店長で曜日の人数2 → だれもいない日が `-2` → 外す → スタッフで同じ名前をえらび直すと「店長が外しました」→ 時間を変える → 「店長が時間を変えました」。読みこみ直しても役が残る。幅 390px で `document.documentElement.scrollWidth <= 390`。ページのエラー0。
  - `shift-supabase-flow.spec.ts`（2アカウント）: 店長が合言葉・名前2人・期間 → スタッフ（`addMember`）は「店長」のボタンが見えず、名前をえらぶ欄が出る → えらぶ → 自分の分を足せる → `__fakeSupabaseSetNow` でしめきりの次の日にすると、足すと `MESSAGES.denied` の文 → 店長は外せる・時間を変えられる → DB（偽物）に平文の名前が無い。別のテスト: `get_me` の無い偽物（`RPC.get_me` を消したもの）で「データベースの準備が古いです。Yuki に知らせてください」。
- [ ] **Step 2:** `npx vitest run tests/unit/project/templates.test.ts` → FAIL。
- [ ] **Step 3:** 答えのアプリを作る。
- [ ] **Step 4:** `npx vitest run tests/unit/project/templates.test.ts` → PASS。`npx playwright test tests/browser/project-template.spec.ts tests/browser/shift-supabase-flow.spec.ts --trace off` → PASS。`npx tsc --noEmit`。
- [ ] **Step 5:** コミット（`シフト: 答えのアプリに、わたし・みんな・店長の画面を足す`）。

### Task 10: 道すじ（guide.yaml）とひな形のファイル

**Files:**
- Modify: `content/project-templates/shift/guide.yaml`、`content/project-templates/shift/app.js`、`content/project-templates/shift/config.js`（1行目だけ）
- Create: `tests/fixtures/shift-guide-steps-1-5.json`
- Modify: `tests/unit/project/templates.test.ts`（`describe("loadProjectTemplate")` と `describe("loadProjectGuide")` の中だけ）

**Interfaces:**
- Consumes: タスク7 の store の export（`parts` の名前は `checkProjectGuide` が export を確かめる）。タスク9 の id はヒントの例に使ってよい（同じでなくてもよい）。
- Produces: 16ステップ（§10 の id の並び）。ひな形 `app.js` の目印 `// ステップ1:`〜`// ステップ16:`（`supabase-login` は15、supabase-js のコメントの import は15と16の間）と、store.js の import の行に新しい部品の名前を**全部**（`getMe, setTrialRole, claimStaff, listPeriods, addPeriod, setPeriodDeadline, addMyShift, listMyShifts, cancelMyShift, getEntryStatus, setWeekdayRequired, setDayRequired, clearDayRequired, listDayBoard, listAllShifts, cutShift, changeShiftTime`）。
- 決めたこと: 「レッスン」は新しく書かない。`related.lessons` は今ある id（`day6-loop`・`day7-form-table`・`day8-layout`・`day9-if`・`day10-array`・`day11-object`・`day12-function`・`day13-dom`・`day14-event`・`day18-async`）だけを指す。ステップ1〜5は §10「ステップの番号の扱い」の `trial-setup` の2文だけ直し、`supabase-login` は列挙された文を名前に直す。fixture は2文を直した**あと**の `id`・`title`・`goal`・`hints`・`parts`・`done_check`。

- [ ] **Step 1: 失敗するテストを書く**
  - ステップの数 `>= 5` かつ `<= 17`、id の並びが §10 の16個。
  - ステップ1〜5 が fixture と `toEqual`。
  - 道すじの JSON に `&&`・`||`・`continue` が無い（今の `function`・`addEventListener(`・`=>` のテストに足す）。どのヒントにも ``` が無い。
  - 6〜14 の各ステップの**最初のヒント**に、そのステップの `parts` の名前が全部ある。`roles` のヒントに「部品を新しくする」と「お試しの役は練習用です。本番では、サーバーが役を決めます」がある。
  - ひな形 `app.js`: どの `parts`（`from: "lib/store.js"`）の名前も store.js の import の行にある。今の目印のテスト（ステップの数だけ、supabase-js のコメントの位置）はそのまま通る。`config.js` の1行目に「ステップ6」が無い。
  - `supabase-login`・`publish`・`trial-setup` の文に「ステップ6」「ステップ7」が無い。
  - `checkProjectGuide("shift", guide, known())` が `[]`。
- [ ] **Step 2:** `npx vitest run tests/unit/project/templates.test.ts` → FAIL。
- [ ] **Step 3:** guide.yaml の6〜14を §10 のとおりに書き（部品・作る・ヒント・done_check。ヒントのコードはインラインで2行相当まで、部品の呼び方は省かずに）、15・16に足し、番号の文を直す。`app.js`・`config.js` を直す。fixture を作る。
- [ ] **Step 4:** `npx vitest run tests/unit/project/templates.test.ts` → PASS。`npm run -s content:check` → エラーなし。`npx playwright test tests/browser/project-template.spec.ts --trace off -g "ひな形"` → PASS（新しい import の行でもネットなしで開く）。`npx tsc --noEmit`。
- [ ] **Step 5:** コミット（`シフト: 道すじを16ステップにし、ひな形の import と目印を新しくする`）。

### Task 11: 手順書・README・プライバシーの設計書

**Files:**
- Modify: `docs/shift-supabase-setup.md`、`templates/shift-privacy/README.md`、`templates/shift-app-answer/README.md`、`docs/superpowers/specs/2026-12-04-shift-app-privacy.md`（「限界」に追記だけ）
- Create: `tests/unit/templates/shift-docs.test.ts`

**Interfaces:**
- Consumes: タスク2 のファイル名（`upgrade-002-requests.sql`・`verify-002.sql`）と表の名前、タスク7 の部品の名前。
- Produces: 設計書 §12 の全部（番号を名前に、「メールに名前を入れない」を必ず守ることに、3. SQL・新しい節「古い形から上げる」・4. 新しい表5つの RLS・7. 名前をえらぶ順・8. verify-002 と手の15項目・9. 困ったとき・10.）。shift-privacy の README の API の表を §5 の約束と部品に。答えの README の「7つのステップ」を名前に。プライバシーの設計書の「限界」に §12 最後の項目。
- [ ] **Step 1: 失敗するテストを書く**（`shift-docs.test.ts`）: 手順書に `ステップ[0-9]` が無い。`upgrade-002-requests.sql`・`verify-002.sql`・`staff_links`・`claim_blocks`・`shift_periods`・`required_weekdays`・`required_dates` がある。手の確かめの番号 (1)〜(15) が全部ある。README の API の表に store の新しい部品の名前が全部ある。4つのファイルに本物らしいメール（今の `EMAIL_RE`。`@example.test` は除く）が無い。
- [ ] **Step 2:** `npx vitest run tests/unit/templates/shift-docs.test.ts` → FAIL。
- [ ] **Step 3:** 書く。
- [ ] **Step 4:** 同じテスト → PASS。`npm run -s content:check`。
- [ ] **Step 5:** コミット（`シフト: 手順書に上げ方・確かめの SQL・名前のえらび方を書く`）。

---

## 終わりの確かめ（全部の波のあと）

- `npx tsc --noEmit` → エラーなし。
- `npx vitest run` → 全部 PASS（`tests/db` をふくむ）。
- `npm run -s content:check` → エラーなし。`npm run -s templates:check` → PASS。
- `npx playwright test tests/browser/project-template.spec.ts tests/browser/shift-supabase-flow.spec.ts tests/browser/project-preview.spec.ts --trace off` → PASS。
- `diff -r templates/shift-privacy content/project-templates/shift/lib` で、ちがうのは README・schema/upgrade/verify・demo・memory-backend だけ。`diff -r content/project-templates/shift/lib templates/shift-app-answer/lib` → 差なし。
- `git diff origin/main --stat -- supabase/migrations` → 空。

## 設計書のあいまいな所の裁定（この計画で決めたこと）

1. memory-backend は local-backend を Map の Storage で包んだもの（決まりを1か所に）。`createMemoryBackend()` は引数なしでも動く（今のテスト）。
2. store が「今日」を知るために、backend に任意の `now()` を足す（local・memory だけ。supabase は無く、store は端末の時計）。日付としめきりで先に断る用途には使わない。
3. 0行で投げる決まりを `setPeriodDeadline`・`deletePeriod` にも広げる。`deleteDateRequired` は0行でも投げない。
4. rules.js に `REASONS`・`managerOnly`・`periodProblem` を足す。スタッフが `cut` の行を取り消すときの文は「この日は、店長が決めています」。
5. 本物の SQL を PGlite（`tests/db`。`btree_gist` も動くことを確かめ済み）で流してテストする。版1の schema は fixture に写す。fake は本物の代わりにせず、同じケース表を3つに流す。
6. `claim_staff` は同時にえらんだときの `unique_violation` を「その名前は、ほかの人がえらんでいます」にする。
7. verify-002 は `request.jwt.claim.sub` と `request.jwt.claims` の両方を入れ、仮の `auth.users` の行を足して最後に `rollback`。
8. schema.sql と upgrade は `create schema if not exists extensions` を先に書く。
9. 「部品を新しくする」は、画面の今の中身に当てて版として残す（ひとこと「部品を新しくする」）。もう新しければ何も書かない。
10. 答えのアプリの `#shift-table` は2列（シフト・状態）。
11. 「レッスン」は新しく書かない（道すじの `related.lessons` で今ある解説を指すだけ）。
