# sim r6 の直し（計画11） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** r6 の監督が見つけた止める問題（無い道具の呼び出しを違反に数える）と、通知の疑いの偽陽性・教材に無い調べ方・考察の順番・JS にまちがいが入らない穴を直し、r7（sonnet のみ）を回せるようにする。

**Architecture:** 道具（scripts/sim）とプロンプトだけ。アプリ本体（src/）と教材（content/）は触らない。

**Tech Stack:** TypeScript（tsx）、Vitest、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-03-codeship-design.md`（§5 合格の基準）。根拠は r6 の洗い出し（ローカルの `sim-runs/r6/findings.md`、gitignore）。必要な部分はこの計画に写した。

## Global Constraints
- `src/**`・`content/**` と Yuki の本番 DB には触らない。
- AI の学習者はリポジトリを読めない。`--bare` や API キーは使わない（Max の OAuth のみ）。
- Playwright は `--trace off`。`playwright install` はしない。
- 確かめのコマンド: `npm run typecheck`、`npm run lint`、`npx vitest run`、`npm run content:check`、`npm run mistakes:stats -- --strict`、関係する Playwright の spec。
- プロンプトに足す文は、道具がまちがいを入れることを学習者に教えない。

## Review Focus
1. 「動かなかった」と見なすのは、本当に何も実行されていない結果だけ（Bash の本物の実行エラー、許可された Read・Write の失敗を取りこまない）。
2. 通知の疑いを減らす直しが、本物の漏れ（Read の前に入れた文字や行を言う・まちがいだけ直す Write）を見のがさないこと。
3. JS のうっかりが、課題の最初のコード（starter）の行・直したかを見分けられない行に入らないこと、undoInjections で正しく戻ること、同じ種で同じ結果になること。
4. JS のうっかりを入れた提出が、学習者の直したあとに満点になれること（入れたまちがいで永久に点がへらない）。

---

### Task 1: 判定の直し（r6 F1・F2）

**Files:**
- Modify: `scripts/sim/learner/transcript.ts`（`transcriptItems`・`scanTranscript`）、`scripts/sim/transcript-checks.ts`（`touchedBeforeRead`・`noticeSuspicions` の by）、summary を作るところ（`scripts/sim/summary.ts`）
- Test: `tests/unit/sim/` の既存のテストに合わせる

- [ ] **Step 1: 無い道具（F1）のテスト。** transcript の形: 名前 `Grep`、input `{"pattern":"[^\\x00-\\x7F]","path":"css-03-layout/css"}`、結果は is_error で本文 `<tool_use_error>Error: No such tool available: Grep. Grep is disabled for this session</tool_use_error>`。→ violations 0、valid true、deniedAttempts に理由 `無い道具（動かなかった）` で1件。もう1つ: Bash で is_error・本文 `Exit code 1` の本物の失敗は、これまでどおり（違反の判定を変えない）。FAIL を確かめる。
- [ ] **Step 2: 直す。** `call.isError && /No such tool available/.test(call.result)` を「動かなかった」とし（既存の notFound と同じ扱いで、理由だけ `無い道具（動かなかった）`）、deniedAttempts に入れる。PASS。
- [ ] **Step 3: 通知の疑い（F2）のテスト2つ。**
  - 学習者の Write（中身 A）→ sim run（まちがいを入れ、ファイルは A′）→ 学習者が中身 A を一字も違わず Write → 疑い 0。
  - 学習者の Write（A）→ sim run（A′）→ 学習者が A とも A′ ともちがう中身（入れた `to` を含まない）を Write → 疑いは1件で、by は `"write-symptom"`（summary の表示は `write（run の出力に症状あり。監督が確かめる）`）。
  - 既存の「Read 前に入れた文字を言う → text」「Edit で to を消す → edit」のテストは変えずに通ること。
- [ ] **Step 4: 直す。** `touchedBeforeRead` で、Write の中身が、その run より前の学習者自身の最後の Write（同じファイル）と同じなら疑いにしない。それ以外の Write による疑いは by を `"write-symptom"` にする。`NoticeSuspicion["by"]` の型に足し、summary の表示を分ける（`write-symptom` は「通知で知った疑い」の件数に入れず、別の行「run の出力から書き直した（監督が確かめる）: N 件」に出す）。PASS。
- [ ] **Step 5:** 確かめのコマンドを通し、コミット `fix(sim): 無い道具の呼び出しを違反にしない・同じ中身の書き直しを通知の疑いにしない（r6）`。

### Task 2: プロンプト（r6 F3・F4）

**Files:**
- Modify: `scripts/sim/prompts/learner-base.md`

- [ ] **Step 1:** 「使えるもの」の節の最後（「おかしいと気づいたまま…」の行のあと）に、そのまま2文を足す:
  - 「ファイルの中を探す命令（grep など）はありません。おかしいときは、ファイルを読む道具で開いて、1行ずつ、自分の書いたものと見比べます。」
  - 「英語の言葉は、教材に出てきたものだけを使います。」
- [ ] **Step 2:** 進め方 6. を「6. 課題のコードを書きます。考察は、まだ書きません。」にする。7. は変えない。
- [ ] **Step 3:** プロンプトの文を見るテストがあれば合わせる。確かめのコマンドを通し、コミット `fix(sim): 探す命令は無いこと・考察はあとで書くことをプロンプトに足す（r6）`。

### Task 3: JS のうっかり（r6 F5）

**Files:**
- Modify: `scripts/sim/inject.ts`（`SlipKind`・`SLIP_KINDS`・`slipEdits`・`SLIP_FILES`）、必要なら `scripts/sim/state.ts`
- Test: `tests/unit/sim/` の inject のテスト、`tests/browser/` の sim の spec（JS の課題で）

- [ ] **Step 1: テストを書く。** `slipEdits("js", text)` が次の候補を出す:
  - `js-drop-paren`: 行に `console.log(` があり、その行の最後の `)` を1つ消す（`console.log("a");` → `console.log("a";`）。1行に1候補。
  - `js-off-by-one`: `for (` の行の `<=` を `<` にする（`i <= 10` → `i < 10`）。
  - `injectSlip` が js のファイルにも入れる（SLIP_FILES に js）。starter と同じ行には入れない。同じ種で同じ結果。`undoInjections` で元に戻る。
  - state の読み込み（`SLIP_KINDS` の検査）で新しい2種が通る。
- [ ] **Step 2:** FAIL を確かめる。
- [ ] **Step 3: 直す。** 上のとおり足す。ほかの種類の候補の作り方は変えない。PASS。
- [ ] **Step 4:** 既存の sim の Playwright spec の形で、js-01-loop の模範解答に `js-off-by-one` を入れた run の出力が満点でないこと（出力の行が1つ足りない）、直した中身で満点になることを確かめる。js-drop-paren を入れた run でエラーの文が出ること。
- [ ] **Step 5:** 確かめのコマンドを通し、コミット `feat(sim): JS のうっかり（閉じかっこの抜け・for の境目）を入れる（r6）`。

### このあと（計画の外）
マージのあと、main で r7 を sonnet の3ペルソナで回す。
