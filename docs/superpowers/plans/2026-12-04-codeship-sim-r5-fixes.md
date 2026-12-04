# sim r5 の直し（計画10） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** r5 の監督が見つけた止める問題2つ（通知で入れたまちがいが漏れる・動かなかった命令を違反に数える）と、考察を結果より先に書く穴を直し、r6 を回せるようにする。

**Architecture:** 道具（scripts/sim）とプロンプトと保存庫だけ。アプリ本体（src/）は触らない。

**Tech Stack:** TypeScript（tsx）、Vitest、Playwright、YAML。

**Spec:** `docs/superpowers/specs/2026-12-03-codeship-design.md`（§5 合格の基準・§7.5 保存庫）。根拠は r5 の洗い出し（ローカルの `sim-runs/r5/findings.md`、gitignore）。必要な部分はこの計画に写した。

## Global Constraints
- `src/**` と Yuki の本番 DB には触らない。
- AI の学習者はリポジトリを読めない。`--bare` や API キーは使わない（Max の OAuth のみ）。
- Playwright は `--trace off`。`playwright install` はしない。
- 確かめのコマンド: `npm run typecheck`、`npm run lint`、`npx vitest run`、`npm run content:check`、`npm run mistakes:stats -- --strict`、関係する Playwright の spec。

## Review Focus
1. mtime を戻したあと、整数ミリ秒でも元と同じになること（Claude Code が「読んだ時より新しい」で変化を見る前提）。
2. 許可で断られた試み・PATH に無くて動かなかった命令・本当に実行された違反を取りちがえないこと（実行された sim 以外の命令は、これまでどおり違反）。
3. プロンプトに足す文が、道具がまちがいを入れることを学習者に教えないこと。

---

### Task 1: 道具の直し（r5 F1・F2）

**Files:**
- Modify: `scripts/sim/app.ts`（`writeKeepingMtime`）、`scripts/sim/learner/claude-args.ts`（`DENIED_BASH`）、`scripts/sim/learner/transcript.ts`（`scanTranscript`）、必要なら `scripts/sim/transcript-checks.ts`（`noticeSuspicions`）
- Test: `tests/unit/sim/` の既存のテストに合わせる

- [ ] **Step 1: mtime（F1）のテストを書く。** 一時ファイルに対し `writeKeepingMtime` を 300 回くりかえし、毎回 `Math.floor(statSync(f).mtimeMs)` と `mtimeMs` が書く前と同じことを確かめる（必要なら関数を export）。FAIL を確かめる。
- [ ] **Step 2: 直す。** `fs.utimesSync(file, before.atimeMs / 1000, before.mtimeMs / 1000)` のように、秒の数で戻す。PASS。
- [ ] **Step 3: 許可（F2）。** `DENIED_BASH` に足す: `sleep`、`wait`、`date`、`which`、`whoami`、`wc`、`sort`、`uniq`、`diff`、`stat`、`file`、`env`、`printenv`、`id`、`uname`、`basename`、`dirname`、`realpath`、`readlink`。既存のテストがあれば、それに合わせて確かめる。
- [ ] **Step 4: 判定（F2）のテストを書く。** transcript の形のテスト2つ:
  - 同じ発言（同じ message.id）で `sim lesson day0-how-to-use 2` と `sleep 1` の Bash が2つ。`sleep 1` の結果が is_error で本文 `Exit code 127` と `sleep: command not found`、permission_decision は accept → violations 0、deniedAttempts に「PATH に無い命令（動かなかった）」として1件、同じ発言の組も違反にしない。
  - 結果の `tool_result_meta[].permission_decision.decision` が `reject` → 断られた試み（本文の文が DENIED_TEXT でなくても）。
  - 既存の「実行された sim 以外の命令は違反」のテストは変えずに通ること。
- [ ] **Step 5: 直す。** `scanTranscript` で上のとおり分ける。exit 127 の判定は「`Exit code 127` かつ `command not found`」の両方を見る。
- [ ] **Step 6: 通知の疑い（F1 の4）。** `noticeSuspicions` に、入れたまちがいの `to`（短いもの、例 `<h1　>`）や行の番号を、そのファイルを Read する前の学習者の文で言ったものも数える。テストを1つ。
- [ ] **Step 7:** 確かめのコマンドを通し、コミット `fix(sim): r5 の直し（mtime を秒の数で戻す・読み取りの命令を断る・動かなかった命令を違反にしない）`。

### Task 2: 考察の順番と保存庫（r5 F3・保存庫の候補）

**Files:**
- Modify: `scripts/sim/prompts/learner-base.md`、`scripts/sim/transcript-checks.ts`、`scripts/sim/summary.ts`（または summary を作るところ）、`content/mistakes/mini-01-profile.yaml`、`content/mistakes/html-03-form.yaml`

- [ ] **Step 1: プロンプト（F3）。** learner-base.md の進め方 7. のあとに、そのまま足す: 「考察は、最後の `sim run` の結果と画面の画像を読んでから書きます。`sim run` と同じ発言で考察を書きません。」
- [ ] **Step 2: 印（F3）。** transcript-checks.ts に、`reflection.txt` への Write・Edit が `sim run` の Bash と同じ message.id にあるものを課題ごとに数える関数を足し、テストを書く。summary に「run と同じ発言の考察: N 課題（課題の id）」を出す。
- [ ] **Step 3: 保存庫。** 次の2件を、既存の項目と同じ形・同じキーの順で足す（`origin`・`persona`・`injected`・`hits` が既存の形に無ければ省く）。説明は既存の correct の書き出しに合わせる。
  - mini-01-profile `blind-third-li-fullwidth-space`（type は既存の blind の形に合わせる）: html は h1「みお」、p「はじめまして、みおです。ケーキとまんがとテニスが好きです。」、ul に `<li>ケーキ</li>` `<li>まんが</li>` `<li　>テニス</li>`。css は `h1 { color: red; }` と `p { background-color: lightyellow; padding: 20px; }`。説明「点はへりませんが、3つ目の `<li　>` に全角スペースがあり、項目のタグとして読まれません。画面では「ケーキ」「まんが」には黒い丸が付き、「テニス」だけ黒い丸の無いただの文字になります。全角スペースを消して `<li>` と書きます。」
  - html-03-form `correct-p-open-fullwidth-space`: html は h1「出費メモ」、`<!-- ここに書きます -->`、p（label for="item" 品名・input text id="item"）、`<p　>`（label for="price" 金額・input number id="price"）、button type="button" id="add" 追加。説明「正解です。点はへらず、見え方も正しいままです（品名・金額の欄が2行に分かれ、その下に追加ボタン）。2つ目の `<p　>` は全角スペースのため段落のタグとして読まれませんが、前の段落と後ろの空の段落が行を分けるので、ずれて見えません。タグの名前のあとは半角スペースにして `<p>` と書くのが正しい形です。」
  - どちらも満点になることを、mistakes の spec（Playwright）で確かめる。
- [ ] **Step 4:** 確かめのコマンドを通し、コミット `fix(sim): 考察を結果より先に書く印・プロンプト・保存庫（r5）`。

### このあと（計画の外）
マージのあと、main で r6 を3ペルソナで回す（sonnet）。同時に、同じ3ペルソナを haiku でも回して比べる（r5 F4）。
