# AI 学習者 1周目の直し（計画5）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 1周目（r1）の監督の洗い出し（`sim-runs/r1/findings.md`、Git の対象外）で見つかった、教材の穴（F1〜F5）を直す。あわせて、AI 学習者を初心者らしくする道具の直し（R1、R2、R4、F6、F7）を入れ、2周目（r2）を回せる状態にする。

**Architecture:**
- 教材の直しは、今ある部品（ランナー、`content/`、保存庫）の中で行う。
- 現実味の直しは `scripts/sim/` だけで行う。どれも「指示文に頼らず、道具で強制する」方針にする（監督の判断：指示は守られなかった）。
- ペルソナ名は wrapper から `SIM_PERSONA` で `sim` に渡す。

**Spec:** `docs/superpowers/specs/2026-12-04-learner-sim-design.md`（§4.2、§4.3、§5、§5.5）。根拠は r1 の findings（このファイルの各 Task に要点を写した）。

## Global Constraints
- ¥0。DB・SQL の変更なし。新しい npm 依存なし。iframe の sandbox は `allow-scripts` だけ。
- 学習者向けの文はやさしい日本語の です・ます体。用語は解説と同じ（実行結果、出力、HTML / CSS / JS タブ）。
- 保存庫は計画ごとに増やす。課題文や解説を変えた課題には、検証済みの新しい間違いを1件以上足す（Task 2）。ラベルは Chromium での見え方に従う。
- 模範解答（`tests/fixtures/solutions`）は満点のまま。`mistakes:verify`、`mistakes:stats --strict`、`content:check` を通す。
- `scripts/sim/` に、内容に固有のコード（課題 id、日の番号、課題の数）を書かない。
- Playwright は必ず `--trace off`。`playwright install` はしない。
- `src/app/**` を触るときは、先に `node_modules/next/dist/docs/` の関係する案内を読む。

## Review Focus
1. **古い画面・古い提出:** エラー文の変更（Task 1）は、保存済みの提出の表示を壊さない。
2. **関所（Task 4）で、学習者が先に進めなくなること。** どの状態からも、`sim` の使い方の文だけで次の一手がわかること。
3. **間違いを入れる層（Task 5）が、模範解答や他のペルソナに効いてしまうこと。** ime 以外では何も変えない。
4. **節ごとの解説（Task 4）で、コードの例や「動かしてみる」の番号が、全文表示とずれること。**

---

### Task 1: 0日目の例と同じエラー文にする（F1）
**Files:** `src/lib/runner/srcdoc.ts`（エラーを文にするところ）、`tests/browser/runner.spec.ts` か `try-example.spec.ts`
- 学習者のコードの構文エラーが、`SyntaxError: Failed to execute 'appendChild' on 'Node': Invalid or unexpected token (2行目)` ではなく、解説（`content/lessons/day0-how-to-use.md`）が予告する `SyntaxError: Invalid or unexpected token (2行目)` で出るようにする。前置きの `Failed to execute '…' on '…': ` を取りのぞく。
- テスト: day0-how-to-use の「動かしてみる」で、エラーを出す例の実行結果の文が、解説に書いてある文と同じ。ほかの種類のエラー（ReferenceError など）は今の文のまま。
- コミット: `fix: 構文エラーの文を、解説の例と同じにする`

### Task 2: 解説と課題文の直し（F2〜F5）と保存庫
**Files:** `content/lessons/day5-js-intro.md`、`content/assignments/{html-01-heading,mini-01-profile,css-02-box}.yaml`、`content/mistakes/` の該当ファイル
- F2: 「なお、計算は左から順に進みます」を、「かけ算 `*` とわり算 `/` は、算数と同じで、たし算・ひき算より先に計算されます。同じ種類の計算（`+` どうしなど）は、左から順に進みます」の趣旨に直す。近くの「動かしてみる」に `console.log(2 + 3 * 4);` を足し、結果の説明を1文添える。
- F3: html-01 の例 `<h1>名前</h1>` を、`<h1>ゆき</h1>` のように具体的な名前にし、「ゆき のところに、あなたの名前を書きます」を足す。explain の例も合わせる。mini-01 の本文にも同じ一言を足す。
- F4: css-02 の「確かめ方」を番号つきの手順にする。「1. まず `background-color` だけを書いて実行する。2. `padding: 20px;` を足して、もう一度実行する」。考察の問いも、この 1. と 2. の比べ方に合わせる。
- F5: mini-01 の本文の最初に「この課題は、HTML タブと CSS タブの両方に書きます」を足す（`writeIn` の型は変えない）。
- 保存庫: 次を最低1件ずつ、検証して足す。
  - js-02: かけ算が先なのを知らずに、かっこで足し算を先にしてしまう間違い（例: `(120 * 3 + 150) * 2`）。
  - html-01: 例をそのまま写した `<h1>名前</h1>`。Chromium では見出しも段落も正しいので、`type: correct`。
  - css-02: 手順 1. の途中のまま、`padding` を書かずに出したもの。
- コミット: `content: 1周目の洗い出しで見つかった解説と課題文の穴を直す`

### Task 3: 道具のルールを強制する（F6・R4・F7）
**Files:** `scripts/sim/learner/{claude-args,run-learner,transcript}.ts`、`scripts/sim/render.ts`、`scripts/sim/prompts/learner-base.md`、`tests/unit/sim/`
- `buildClaudeArgs` に `--disallowedTools` を足し、`cat`、`echo`、`printf`、`tee`、`ls`、`cd`、`grep`、`find`、`head`、`tail`、`sed` を Bash で使えないようにする。書くのは Write / Edit だけ。まず `claude --help` で書き方を確かめる。
- `;` などでつないだ sim は、違反として数える（計画4 の「sim だけのつなぎは良い」の判断を取り消す）。`learner-base.md` に「sim の命令は1回に1つだけ打ち、結果を読んでから次を打ちます」を足す。
- `status.json` に `valid: boolean` を足す。違反が1件でもあれば `false`。`sim:summary` は `valid` が false のペルソナで、基準1を「未判定」にする。
- `sim:render` は、本物の実行結果の欄と同じ幅（調べて決める。無ければ 800×600）で、iframe 全体を撮る。
- 確かめ: 短い生の `claude -p` で、`cat > x <<EOF` と `echo a > x` が断られることを確かめ、報告に書く。
- コミット: `fix(sim): 学習者の道具のルールを強制する`

### Task 4: 情報の出し方と関所を sim で決める（R2）
**Files:** `scripts/sim/app.ts`、`scripts/sim/lesson-text.tsx`、`scripts/sim/state.ts`、`scripts/sim/learner/run-learner.ts`（wrapper に `SIM_PERSONA`）、`scripts/sim/prompts/`、`tests/unit/sim/`
- `sim lesson <id>` は目次を出す。目次は、節（`## ` 見出し）の番号と見出し、各節の「動かしてみる」の番号。`sim lesson <id> <節の番号>` で、その節の本文を出す。「動かしてみる」の番号は、全文表示のときと同じにする。
- skimmer（`SIM_PERSONA=skimmer`）は、1つの解説につき本文を見られるのは1節まで。2節目は「この解説は、もう読み飛ばしました（目次とコードは見られます）」と出す。目次には、各節のコードの部分も出す。
- `submit <id> <dir>` は、同じ中身で `run` をしていなければ断る。「提出の前に、`sim run <id> <dir>` で実行結果を確かめましょう」と出す。
- `assignment <id>` は、その課題の日の解説で、`try` を1回もしていなければ断る（その日の解説に「動かしてみる」が無いときは断らない）。
- どれも、断った回数を `commands.jsonl` に残し、`sim:summary` に出す。
- `learner-base.md` の「進め方」を、新しい命令の形に合わせる。
- コミット: `feat(sim): 解説を節ごとに出し、run と try を先にさせる`

### Task 5: ime のまちがいを決まった規則で入れる（R1）
**Files:** `scripts/sim/inject.ts`（新規）、`scripts/sim/app.ts`、`tests/unit/sim/inject.test.ts`
- `SIM_PERSONA=ime` のときだけ、`run` の前に、学習者のファイル（html、css、js）を変える（最終レビューで直した: `submit` では変えない。`submit` は同じ中身の `run` が要るので、その中身にはもう入っている。課題の最初のコードと同じ行も変えない）。日本語の文字（ひらがな、カタカナ、漢字、全角の句読点）のすぐあとに来る `( ) ; : " / < > { }` と半角スペースを、対応する全角にする。
- 変えるかどうかは、種（ペルソナ・課題・その課題の提出の回数）から決まる疑似乱数で、場所ごとに 1/2 にする。同じ種なら同じ結果になる。変えたファイルは書き戻し、`commands.jsonl` に「入れたまちがい」として残す。
- 学習者が直した場所（前回変えて、今回は半角に戻っている場所）は、もう変えない。その記録は状態に持つ。
- 同じ課題で3回目の提出からは、何も変えない（直し方を学べたとみなし、詰まりを作り続けない）。
- テスト: 同じ種で同じ結果。日本語のあとの記号だけが変わる。ime 以外では何も変わらない。直した場所は戻らない。3回目からは変えない。模範解答に ime の種を当てても、満点でない結果になる課題が1つ以上ある（効いていることの確かめ）。
- コミット: `feat(sim): ime のペルソナに、日本語入力のままのまちがいを入れる`

---

## そのあと（main のセッションが行う）
- 2周目（r2）を3人で回す。監督の洗い出しを行い、Yuki に短く報告する。
- 合格の基準（§5）を見て、さらに直すか、R3（写す前に出どころを書く）、R5（Haiku との A/B）を足すかを決める。
