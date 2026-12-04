# sim r4 の直し（計画9） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** r4 の監督が見つけた止める問題（「■ 操作の結果」が本物の sim で出ない）と、小さな課題文・ペルソナの穴を直し、r5 を回せるようにする。

**Architecture:** 道具（scripts/sim）の直しと、教材・プロンプトの文言の直しの2つ。アプリ本体（src/）は触らない。

**Tech Stack:** TypeScript（tsx で動く sim）、Playwright、Vitest、YAML の教材。

**Spec:** `docs/superpowers/specs/2026-12-03-codeship-design.md`（§5 の合格の基準・§7.5 の保存庫）。根拠は r4 の洗い出し（ローカルの `sim-runs/r4/findings.md`、gitignore）。必要な部分はこの計画に写した。

## Global Constraints
- アプリ本体（`src/**`）と Yuki の本番 DB には触らない。
- AI の学習者はリポジトリを読めない。`--bare` や API キーは使わない。
- Playwright は必ず `--trace off`。`playwright install` はしない。
- 確かめのコマンド: `npm run typecheck`、`npm run lint`、`npx vitest run`、`npm run content:check`、`npm run mistakes:stats -- --strict`、関係する Playwright の spec。
- `grading-baseline.json` は変えない（教材の文言だけの直しで採点は変わらない）。

## Review Focus
1. tsx で動かしたときに evaluate に渡す関数が `__name` などの変換の残りに触れないこと（Playwright の変換では隠れる）。
2. 操作の失敗を黙って捨てないこと（run の出力は学習者に見えるので、学習者向けの文には内部のエラーを出さず、記録側に残す）。
3. プロンプトに足す文が、学習者に sim の仕組み（道具がまちがいを入れること）を教えないこと。

---

### Task 1: 「■ 操作の結果」を tsx の sim でも出す（r4 F1）

**Files:**
- Modify: `scripts/sim/operate.ts`
- Test: tsx の道で確かめるテスト（`tests/browser/` か `tests/unit/sim/` の、既存の sim の子プロセスのテストのやり方に合わせる）

- [ ] **Step 1: 失敗するテストを書く。** 子プロセスで tsx を通して（`npx tsx` で operate を呼ぶ小さな入口、または `npm run sim -- run` と同じ道）、html-03-form の模範解答に対して `probeOperations` → `formatOperations` を動かし、出力に `■ 操作の結果` と `入力欄（id="price"）` を含むことを確かめる。
- [ ] **Step 2:** そのテストを動かして FAIL（`__name is not defined` 由来で節が出ない）を確かめる。
- [ ] **Step 3: 直す。** `frame.evaluate` / `evaluateHandle` / `h.evaluate` に渡す関数の中で名前付きの関数式・const 関数を使わない。既存の `DESCRIBE_SRC` と同じく、文字列の本体を iframe 側で `new Function` などで作るか、関数をインラインにする。変換に頼らない形にそろえる。
- [ ] **Step 4:** `operateAfter` の `catch {}` で、エラーを記録に残す（学習者に見える run の出力には出さない。stderr か commands.jsonl の `operateError` など、既存の記録の形に合わせる）。そのことを確かめるテストを1つ足す。
- [ ] **Step 5:** Step 1 のテストが PASS。確かめのコマンドをすべて通す。
- [ ] **Step 6:** コミット `fix(sim): tsx で動かしても「操作の結果」が出るようにする`。

### Task 2: 課題文・ペルソナ・保存庫（r4 F2・F3・F5・F6 と保存庫の候補）

**Files:**
- Modify: `content/assignments/mini-02-shift.yaml`、`scripts/sim/prompts/learner-base.md`、`persona-skimmer.md`、`persona-literal.md`、`content/mistakes/html-02-list.yaml`

- [ ] **Step 1: mini-02（F6）。** 課題文の HTML の「名札と入力欄」の点に、そのまま足す: 「for と id の名前は自分で決めます（ローマ字で `jikan` のようにしてもかまいません）」。
- [ ] **Step 2: learner-base.md（F2・F3・F5）。** 次の3文を、ふさわしい節に足す。sim の仕組み（道具がまちがいを入れること）には触れない。
  - 「ファイルの中身が書いたつもりとちがったら、自分の打ちまちがいとして扱います。」
  - 「おかしいと気づいたまま、結果を見るためだけに提出しません。直してから提出します。」
  - 「提出のたびに、notes.md にその課題の見出しを1つ足します（迷いが無ければ『特になし』と書きます）。」
- [ ] **Step 3: persona-skimmer.md（F2）。** 足す: 「書いたファイルは、run の結果か画面の画像でおかしいと思ったときだけ開きます。」
- [ ] **Step 4: persona-literal.md（F3）。** 足す: 「提出の前に、確かめ方の『成功』の文と画面の画像を1つずつ見比べ、ちがえば直します。」
- [ ] **Step 5: 保存庫。** `content/mistakes/html-02-list.yaml` に次を足す（既存の項目と同じ形・同じキーの順。`origin`・`persona`・`injected` のキーが既存の形に無ければ、既存の形に合わせて省く）:
  - id `correct-a-missing-slash-at-end`、type `correct`
  - html: 好きなもの の h2、ケーキ・まんが・テニス の ul、`<p><a href="https://www.jma.go.jp/">天気予報を見る<a></p>`
  - explain: 「リンクのあとの `</a>` が `<a>` になっていますが、ブラウザは前のリンクをそこで終わらせるので、見え方は正しいままです（黒い丸の3項目と、青い下線のリンク）。終了タグには `/` を付けて `</a>` と書くのが正しい形です。」
  - 採点が満点になることを、既存の保存庫のテスト（mistakes の spec）で確かめる。
- [ ] **Step 6:** `npm run content:check`、`npm run mistakes:stats -- --strict`、mistakes の spec、vitest を通す。
- [ ] **Step 7:** コミット `fix(content): r4 の直し（mini-02 の id の名前・ペルソナの文・保存庫）`。

### このあと（計画の外）
マージのあと、main で r5 を3ペルソナで回し、監督に確かめさせる。Haiku との A/B（r4 F4）は r5 の結果を見てから決める。
