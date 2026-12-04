# Webアプリのしくみ（16・17日目）（計画13） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 基礎期の終わりに、フロントエンド・バックエンド・DB のしくみを読む解説2日分と、説明して答える課題2問（保存庫つき）を足す。

**Architecture:** 中身だけ（`content/lessons`・`content/assignments`・`content/mistakes`）と設計書。アプリ本体（`src/`）と採点のしくみは変えない。答えの表は自動の検査、考察は `ai`（メンターが見る）。

**Tech Stack:** Markdown の解説、YAML の課題と保存庫、既存の `content:check`・`mistakes:stats`・`grading:baseline`。

**Spec:** `docs/superpowers/specs/2026-12-04-web-app-basics-design.md`（親: `docs/superpowers/specs/2026-12-03-codeship-design.md`、名前の守り方: `docs/superpowers/specs/2026-12-04-shift-app-privacy.md`）

## Global Constraints
- `src/**` と Yuki の本番 DB には触らない。秘密の値・実在のメールを書かない。
- 解説の書き方は既存の解説（例 `content/lessons/day10-review.md`・`day7-form-table.md`）にそろえる: やさしい日本語、です・ます、英語の言葉は初めて出すときに意味を書く、見出しは `##`。
- 課題の YAML は既存（例 `content/assignments/html-04-table.yaml`）の形。各基準に `condition`・`label`・`deduct`・`explain`・`check`。考察の基準 `reflection` は `check: { type: ai }`。
- 保存庫 `content/mistakes/<課題id>.yaml` は既存（例 `content/mistakes/html-04-table.yaml`）の形で 30件以上、`npm run mistakes:stats -- --strict` が通ること。
- 新しい課題を足したら `npm run grading:baseline` で `tests/fixtures/grading-baseline.json` を作り直す（既存の課題の行は変わらないこと）。
- 確かめのコマンド: `npm run typecheck`、`npm run lint`、`npx vitest run`、`npm run content:check`、`npm run mistakes:stats -- --strict`。
- 学習者はバックエンドや DB のコードを書かない。解説にも SQL やサーバーの JS は載せない（ことばと図の表だけ）。

## Review Focus
1. 行ごとの答えの検査: 正しい答えを書いた表（「フロントエンド（ブラウザ）」のように言葉を足したものも）が満点になり、答えの行を入れかえた表は点がへる。保存庫の correct と wrong でこれを押さえる。
2. 表の外（表の下の文など）に答えの言葉を書いても、行の検査が通らないこと（行は `<tr>`…`</tr>` の中だけを見る）。
3. starter のまま提出すると、答えの基準がすべて落ちる（満点にならない）。
4. 解説の codeship の説明が本当の作り（ブラウザの iframe で実行・サーバーで採点・Supabase に保存・秘密の鍵はサーバーだけ）と食い違わない。
5. 17日目の暗号化の説明が `docs/superpowers/specs/2026-12-04-shift-app-privacy.md`（合言葉と鍵はサーバーに送らない・限界・職場の許可）と食い違わない。

---

### Task 1: 16日目「Webアプリのしくみ」と課題 `web-01-where`

**Files:**
- Create: `content/lessons/day16-web-app.md`、`content/assignments/web-01-where.yaml`、`content/mistakes/web-01-where.yaml`
- Modify: `tests/fixtures/grading-baseline.json`（作り直し）、課題の数を数えるテストがあれば合わせる

- [ ] **Step 1: 解説を書く。** front matter: `id: day16-web-app`、`title: Webアプリのしくみ`、`day: 16`、`order: 1`、summary は1文。節（設計書のとおり）: たとえ（客席＝フロントエンド・厨房＝バックエンド・倉庫＝DB）／codeship ではどこで何が動くか（表: 「実行」→ブラウザ、点をつける→サーバー、ログインの確かめ→サーバー、提出と点数→DB）／頼みと答え（リクエスト・レスポンス）／採点をブラウザでしない理由（ブラウザの中は使う人が書きかえられる。秘密の鍵はサーバーにだけ）／`localStorage` と DB のちがい（自分の端末だけ ↔ みんなで共有、別の端末からも見られる）／まとめ。今日の課題の答えをそのまま書かない（同じ4つの機能を同じ言い方で並べた表を載せない。たとえば解説の表は「エディタに書いた文字を見る」など課題とずらした例にしてもよい）。
- [ ] **Step 2: 課題を書く。** `id: web-01-where`、`title: codeship のどこで動く？`、`day: 16`、`order: 1`、`points: 10`、`write_in: html`、`lesson: day16-web-app`。
  - starter（HTML）: `<h1>codeship のしくみ</h1>`、`<!-- 2列目に、フロントエンド・バックエンド・DB のどれかを書きます -->`、`<table>` に見出しの行 `<tr><th>機能</th><th>どこで動く</th></tr>` と、4行 `<tr><td>「実行」を押してコードを動かす</td><td></td></tr>`・`<tr><td>提出したコードに点をつける</td><td></td></tr>`・`<tr><td>点数を残して、次の日も見られるようにする</td><td></td></tr>`・`<tr><td>ログインした人が本人か確かめる</td><td></td></tr>`。
  - statement: 2列目の空いたマスに `フロントエンド`・`バックエンド`・`DB` のどれか1つを書く。言葉を足してもよい（例 `フロントエンド（ブラウザ）`）。1つのマスに2つの場所を書かない。表の外に書かない。確かめ方: 実行して表に4つとも出ているか。
  - 答え: 実行→フロントエンド、点をつける→バックエンド、点数を残す→DB、ログイン→バックエンド。
  - criteria（計 10点に合わせて deduct を決める。考察 2点）:
    - 行ごとに1つ（`run` / `grade` / `store` / `login`）: `check: { type: regex, target: html, violated_when: no_match }`。pattern は「`<tr>` から `</tr>` までの1行の中に、その機能の言葉（例 `実行`）と答えの言葉（例 `フロントエンド`）の両方がある」。`</tr>` をまたがない（`(?:(?!</tr>)[\s\S])*`）。`DB` は `DB|ＤＢ|データベース` を答えとして認める。
    - 2つの場所を1マスに書いたもの（例 `フロントエンドとバックエンド`）は、その行の検査を通さない（同じ行に別の場所の言葉があれば violated になる pattern にする。考え方: 「その行に答えがあり、ほかの2つの場所の言葉が無い」）。
    - `reflection`: `ai`。explain は「点をつけるのをブラウザでしない理由（ブラウザの中は書きかえられる・秘密の鍵）を、自分の言葉で」。
  - reflection_prompt: `点をつけるのを、ブラウザではなくサーバーでするのはなぜですか。解説を読んで、自分の言葉で説明してください。`
- [ ] **Step 3: 保存庫を書く。** 30件以上。correct（言葉を足したもの・全角の ＤＢ・データベース・空白や改行のちがい）、wrong（行の入れかえ・空のまま・1マスに2つ・表の外に答え・ログインを DB と書いた など）、それぞれ `hits` を正しく。考察も正しいもの・ずれたものを入れる。
- [ ] **Step 4: 確かめる。** `npm run content:check`・`npm run mistakes:stats -- --strict` が通る。`npm run grading:baseline` を回し、`git diff --stat tests/fixtures/grading-baseline.json` で足した行だけが増えていること。typecheck・lint・vitest が通る。
- [ ] **Step 5: コミット** `feat(content): 16日目 Webアプリのしくみと課題 web-01-where（計画13）`

### Task 2: 17日目「みんなで使うアプリと名前の守り方」と課題 `web-02-shift`、設計書の直し

**Files:**
- Create: `content/lessons/day17-shared-app.md`、`content/assignments/web-02-shift.yaml`、`content/mistakes/web-02-shift.yaml`
- Modify: `tests/fixtures/grading-baseline.json`、`docs/superpowers/specs/2026-12-03-codeship-design.md`（§2 の対象外の1行・§8.2 の設計の基準）

- [ ] **Step 1: 解説を書く。** front matter: `id: day17-shared-app`、`title: みんなで使うアプリと名前の守り方`、`day: 17`、`order: 1`。節: 自分だけのアプリ（`localStorage`）と職場で共有するアプリのちがい／共有するシフト管理の構成（画面＝ブラウザ、ログインの確かめ＝サーバー、シフトをしまう＝DB）／自分の職場の行しか読めないしくみ（RLS の名前は出してよいが書き方は出さない）／DB が漏れたら？ 名前はブラウザで暗号化してから送る。合言葉から鍵を作り、合言葉と鍵はサーバーに送らない。サーバーで暗号化しない理由（鍵がサーバーにあると、サーバーごと破られたら漏れる）／限界（端末の乗っ取り、合言葉を忘れると戻せない、日時はそのまま、職場の許可）／暗号化の部分は、メンターが用意するひな形を使う（学習者は画面と機能を作る）／構成を3文で説明する型（「画面は〜、〜はサーバーで、〜は DB にしまう。名前は〜」）。秘密の値・実在の職場名を書かない。課題の答えの表をそのまま載せない。
- [ ] **Step 2: 課題を書く。** `id: web-02-shift`、`title: シフト管理アプリの構成`、`day: 17`、`order: 1`、`points: 10`、`write_in: html`、`lesson: day17-shared-app`。
  - starter: `<h1>シフト管理アプリの構成</h1>`、`<table>` に見出し `<tr><th>部品</th><th>どこで動く</th><th>何をする</th></tr>` と4行（`シフトの表を画面に出す`・`ログインした人が職場の人か確かめる`・`シフトをしまって、みんなが見られるようにする`・`名前を暗号化する`）、2列目と3列目は空の `<td></td>`。
  - 答え: 画面→フロントエンド、ログイン→バックエンド、しまう→DB、暗号化→フロントエンド。
  - criteria（計 10点、考察 2点）: Task 1 と同じ形の行ごとの検査4つ。3列目: 4行とも3列目に1文字以上ある（`html_has` か regex。空の `<td></td>` が残っていたら violated）。`reflection`: `ai`。
  - reflection_prompt: `名前を、ブラウザで暗号化してからサーバーに送るのはなぜですか。サーバーで暗号化するやり方と比べて、説明してください。`
- [ ] **Step 3: 保存庫を書く。** 30件以上（Task 1 と同じ考え方。暗号化をバックエンドと書いた wrong、3列目が空の wrong を必ず入れる）。
- [ ] **Step 4: 設計書を直す。** 親設計 §2 の「HTML/CSS/JS 以外の言語（Python など）やサーバーサイドの学習」を「HTML/CSS/JS 以外の言語（Python など）や、サーバーサイドのコードを書くこと（しくみの理解は基礎期の終わり、16・17日目に読む）」に。§8.2 の後ろに「設計のレビュー基準の例」を1つ足す: 「構成（どこで何が動くか、データをどこにしまうか）を、自分の言葉で説明している」。
- [ ] **Step 5: 確かめる。** Task 1 Step 4 と同じ。
- [ ] **Step 6: コミット** `feat(content): 17日目 みんなで使うアプリと課題 web-02-shift・設計書に構成の説明（計画13）`

### このあと（計画の外）
マージのあと、時間があれば sim（sonnet、1人）で16・17日目を通す。
