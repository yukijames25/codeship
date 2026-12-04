# sim r7 の直し（計画12） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** r7 の監督の洗い出し（止める問題は無し）のうち、r8 の数字を読めるようにする直し（考察の印の誤り・読まずに書き直す・6. の文）と、軽い直し（エラー文の解説・skimmer の決まりのぶつかり・JS のうっかりのかたより）をまとめて入れる。

**Architecture:** 道具（scripts/sim）・プロンプト・解説1行。アプリ本体（src/）と課題・採点（content/assignments・content/mistakes）は触らない。

**Tech Stack:** TypeScript（tsx）、Vitest、Playwright、Markdown の解説。

**Spec:** `docs/superpowers/specs/2026-12-03-codeship-design.md`（§5 合格の基準）。根拠は r7 の洗い出し（ローカルの `sim-runs/r7/findings.md`、gitignore）。必要な部分はこの計画に写した。

## Global Constraints
- `src/**`・`content/assignments/**`・`content/mistakes/**` と Yuki の本番 DB には触らない。`grading-baseline.json` は変わらないこと。
- AI の学習者はリポジトリを読めない。`--bare` や API キーは使わない（Max の OAuth のみ）。
- Playwright は `--trace off`。`playwright install` はしない。
- 確かめのコマンド: `npm run typecheck`、`npm run lint`、`npx vitest run`、`npm run content:check`、`npm run mistakes:stats -- --strict`、関係する Playwright の spec。
- プロンプトに足す文は、道具がまちがいを入れることを学習者に教えない。

## Review Focus
1. 考察の印: 「結果を読んだあと、考察の Write ともう一度の run を同じ発言で出した」は印を付けない。「最後にコードを変えたあと、その run の結果が出る前に書いた考察」は、同じ発言でも別の発言でも印を付ける。
2. 「読まずに書き直した」: 入れた run のあと、そのファイルを Read する前の Write・Edit でまちがいが消えたものだけ。Read してから直したものを取りこまない。
3. うっかりの選び方を変えても、同じ種で同じ結果・starter の行に入れない・見分けられない行に入れない、は保たれる。
4. 解説に足す1行は、教材のほかの節の言い方（エラーの読み方）と食い違わない。

---

### Task 1: 道具（r7 F1・F3 の3・F6）

**Files:**
- Modify: `scripts/sim/transcript-checks.ts`（`reflectionsBeforeRun`・`reflectionsWithRun`）、`scripts/sim/summary.ts`、`scripts/sim/inject.ts`（`injectSlip` の選び方）、必要なら `scripts/sim/prompts/supervisor.md`（summary の行の名前が変わったとき）
- Test: `tests/unit/sim/` の既存のテストに合わせる

- [ ] **Step 1: 考察の印（F1）のテスト。** 新しい関数 `reflectionsBeforeResult(lines, workDir): string[]`（課題 id、出た順、重ねない）:
  - コードの Write → run（結果あり）→ 同じ発言で reflection の Write と run → 印なし。
  - コードの Write → run → コードの Write（または Edit）→ reflection の Write → run → 印あり（コードを変えたあと、その run の結果の前）。
  - コードの Write と reflection の Write が同じ発言で、まだ一度も run していない → 印あり（今の「run の前に書いた考察」と同じ）。
  - 拒まれた・エラーの Write は数えない。
- [ ] **Step 2: 直す。** `reflectionsBeforeRun` と `reflectionsWithRun` を `reflectionsBeforeResult` 1つにまとめる。「その課題のフォルダの html・css・js に最後に書いた（Write・Edit）あと、そのフォルダの sim run の結果がまだ出ていない」ときに reflection.txt へ中身のある Write・Edit をしたら印。summary の2行を1行「結果の前に書いた考察: N 課題（id）」にする。supervisor.md に古い2行の名前があれば合わせる。PASS。
- [ ] **Step 3: 読まずに書き直した（F3 の3）のテスト。** うっかり・全角それぞれについて:
  - 入れた run → Read → Write でまちがいが消えた → 「読んで直した」。
  - 入れた run → Read なしで Write（まちがいが消えた）→ 「読まずに書き直した」。
  - summary の行が「うっかり N 件（読んで直した A・読まずに書き直した B・残った C）」「全角 N か所（読んで直した A・読まずに書き直した B・残った C）」になる（A+B+C=N）。
- [ ] **Step 4: 直す。** transcript-checks.ts に、入れたまちがいごとに、それを消した学習者の Write・Edit の前に、その run のあと同じファイルの Read があったかを見る関数を足す（`touchedBeforeRead` と同じ入力の流れを使う）。state の fixed はそのまま使い、fixed のものを読んだ／読まないに分ける。transcript が無いときは今までの1つの数（直した）を出す。PASS。
- [ ] **Step 5: うっかりの選び方（F6）のテスト。** `injectSlip` で:
  - 候補にある種類のうち1つを等しい確率で選び、その種類の中で位置を選ぶ。js の候補があるときは js の種類だけから選ぶ。
  - console.log の行が5つと for の行が1つの js で、多くの種（例: 200）のうち js-off-by-one が 30% 以上選ばれる。
  - 同じ種で同じ結果、starter の行・見分けられない行には入れない（既存のテストが通る）。
- [ ] **Step 6: 直す。** `injectSlip` の pick を上のとおりに（乱数は今の種から2つ取る）。PASS。種が同じでも r7 と場所が変わることを、コミットの本文に書く。
- [ ] **Step 7:** 確かめのコマンドを通し、コミット `fix(sim): 考察の印を結果の前だけに・読まずに書き直したを分ける・うっかりの種類を等しく選ぶ（r7）`。

### Task 2: プロンプトと解説（r7 F1 の3・F2・F3 の1と2・F4・F5）

**Files:**
- Modify: `scripts/sim/prompts/learner-base.md`、`scripts/sim/prompts/persona-skimmer.md`、`content/lessons/day0-how-to-use.md`

- [ ] **Step 1: learner-base.md「使えるもの」。** 「ファイルの中を探す命令（grep など）はありません。おかしいときは、ファイルを読む道具で開いて、1行ずつ、自分の書いたものと見比べます。」を次の文に置きかえる:
  「ファイルの中を探す命令（grep など）はありません。run の結果がおかしいときは、直す前に、必ずファイルを読む道具で開き直します。run の前に開いた中身ではなく、いまの中身を見ます。どこがちがうかを見つけてから、そこを直します。開かずに同じ中身を打ち直すことはしません。」
- [ ] **Step 2: learner-base.md「進め方」。**
  - 6. を「6. 課題のコードを書きます。考察のファイルは、まだ開きません。コードと同じ発言で考察を書きません。」にする。
  - 7. のあとの「考察は、最後の `sim run` の結果と画面の画像を読んでから書きます。`sim run` と同じ発言で考察を書きません。」はそのまま残す。
  - 8. の最後に足す:「考察（reflection.txt）だけを書きかえたときは、sim run をし直さずに、出ている提出の命令で提出できます。」
- [ ] **Step 3: persona-skimmer.md。**
  - 「書いたファイルは、run の結果か画面の画像でおかしいと思ったときだけ開きます。」→「書いたファイルは、run の結果か画面の画像でおかしいと思ったときは、打ち直す前に開きます。」
  - 「早めに提出します。そして、結果の文を読んで、直します。」のすぐあとに足す:「おかしいと気づいたときは、提出の前に直します（早めの提出は、確かめ方を全部ためさずに出すことです）。」
- [ ] **Step 4: 解説（F4）。** `content/lessons/day0-how-to-use.md` の「エラーはこわくない」の `(2行目)` の箇条のすぐあとに、1行の箇条を足す:
  「- `)` を忘れると `SyntaxError: missing ) after argument list (3行目)` のように出ます。英語がわからなくても、その行の番号の行で、出ている記号（ここでは `)`）を探しましょう。」
- [ ] **Step 5:** sim run と sim submit が reflection.txt だけの書きかえで今どう動くか（提出が断られないか）を、既存の gates のテストで確かめる。断られるなら、8. に足す文を入れず、その旨を報告する。
- [ ] **Step 6:** 確かめのコマンドを通し（`content:check`・`grading:baseline` が変わらないこと）、コミット `fix(sim): 開き直してから直す・考察はコードとは別に・skimmer の提出の決まり・エラー文の解説（r7）`。

### このあと（計画の外）
マージのあと、main で r8 を sonnet の3ペルソナで回す。
