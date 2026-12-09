# codeship 計画6 設計書: 2〜3週目の解説と課題

- 日付: 2026-12-04
- 親の設計書: `docs/superpowers/specs/2026-12-03-codeship-design.md`（以下「親」。§6.4、§7.2、§7.4）
- 形をそろえる元: `docs/superpowers/specs/2026-12-04-week1-lessons-design.md`（以下「計画2」）
- 採点: `docs/superpowers/specs/2026-12-04-grading-accuracy-design.md`（以下「計画3」）
- 反省の元: AI 学習者の1周目の記録（`sim-runs/r1/findings.md`。git の外にある。以下「r1」）
- 状態: 確定。Yuki が §8 の5つをすべて承認済み。このまま実装計画にする

## 1. 意図と背景

1週目（0〜6日目、課題8問、解説9ページ）はできています。学習者は 2026-12-11 に始めるので、7日目（2週目の始め）には **12/18 ごろ**、11日目（3週目の始め）には **12/22 ごろ**に着きます。それまでに教材を出します。

親 §7.4 は、基礎期の必須課題を**約20問**とし、範囲を「`localStorage` に保存する一覧型のアプリ（シフト記録・出費記録）を作るのに要るもの」に絞っています。1週目の8問に、この計画の **12問** を足して20問になります。

2〜3週目は、学習者の作りたいアプリに向けた1本の道にします。

> 手で書いた表（2週目）→ データ（配列とオブジェクト）から計算する → データから画面を作る → ボタンで足す → 閉じても消えない（3週目）

3週目のミニ制作「出費メモ」は、開発期で作るアプリの小さな見本です。

成功の姿: 1週目を終えた学習者が、解説を順に読み、誰にも聞かずに12問を提出できます。3週目の終わりに、「入力 → 一覧 → 合計 → 保存」の形のアプリを、自分の手で1つ作り終えています。

## 2. Goals / Non-goals / Anti-goals

### Goals
1. 7〜15日目の解説 **11ページ**と、必須課題 **12問**（ミニ制作2問を含む）を、計画2と同じ形で用意する。
2. 範囲は親のとおり: 入力欄、表、並べ方の基本（flex）、条件分岐、配列、オブジェクト、関数、DOM 操作、イベント、`localStorage`。
3. 題材はシフトか出費だけにする。データの形（`{ item, price }` と `{ date, hours }`）を課題をまたいで使い続け、ミニ制作3「出費メモ」につなげる。
4. イベントと `localStorage` の課題を、**動きで**採点する（§5.1 の実行の仕組みの追加）。コードの文字だけで採点しない。
5. 12問すべてに間違い方の保存庫（各30件以上）を用意する。種は §5.3 の各課題に書く。

### Non-goals（今回はやらない）
- 発展課題（親 §7.4 の任意の約10問）。
- 新しい**判定の種類**（criterion type）。基準は今ある `html_has`・`css_has`・`js_uses`・`js_not_uses`・`console_equals`・`text_includes`・`regex`・`ai` だけで書く。足すのは「実行のしかた」だけ（§5.1）。
- 考察の AI 採点（R2）。考察は1週目と同じく `ai`（暫定）。
- 開発期の複数ファイルのプロジェクトや、公開ページ（`/p/<id>`）での `localStorage`。ただし §5.1 の仕組みは、開発期にそのまま使える形にする。
- `<form>`・グリッド・レスポンシブ・アニメーション・`fetch`・日付の計算・`const` と `let` の使い分け・アロー関数・テンプレート文字列・`forEach` / `map`・`innerHTML` を**教える**こと。使っても減点しない（js-07 の `function` の指定だけは例外。§8 の5）。

### Anti-goals（これが起きたら、動いていても失敗）
- 正しく動くコードを、採点がまちがいと言う（計画3と同じ。うその指摘がいちばん害が大きい）。とくに `localStorage` のエラーや `form` の送信が止まることのような、**codeship の実行環境のせいで**起きることを、学習者のまちがいとして減点する。
- 課題文の例が、そのまま写せる答えになる（r1 F3）。解説の例は本・読書の題材にし、課題（出費・シフト）と分ける。
- 考察が、任意の手順で見たものに頼る（r1 F4）。考察で聞くことは、確かめ方の**番号つきの、かならずやる手順**に入れる。
- 複数のタブに書く課題で、書く場所の表示が1つのタブしか指さない（r1 F5）。本文の1行目に「この課題は HTML・CSS・JS の3つのタブに書きます」と書く。
- 1日の量が60分を大きく超える。

## 3. 制約

- 親と計画2の制約をすべて引き継ぐ: 運用費0円、`sandbox="allow-scripts"` だけの iframe、DB の変更なし（Supabase で SQL を実行する作業を増やさない）、Yuki が手で実行する作業なし、秘密情報を書かない、教材は Claude が下書きし Yuki が PR で確認、1ページ約2,000字、やさしい日本語の です・ます体。
- 1日30〜60分。1問は15〜30分で解ける大きさ。
- 提出の本文（`src/lib/submissions/request.ts` の `RunResult` の形）を変えない。サーバーの採点と DB はそのまま使えます。
- 作業は専用の worktree とブランチで行う。AI 学習者の試験が別の場所で動いているので、`scripts/sim/` の変更（§5.1.6）は、その試験が終わってから積む。

### 3.1 実行環境で分かったこと

`src/lib/runner/`・`src/lib/grading/`・`src/app/assignments/[id]/workspace.tsx` を読み、B1・B2・B6 はヘッドレスの Chromium（`allow-scripts` だけの `srcdoc` の iframe）で確かめました。

| # | 分かったこと | 確かめ方 | 影響 |
|---|---|---|---|
| B1 | **`localStorage` は使えない。** 読んだだけで `SecurityError: Failed to read the 'localStorage' property from 'Window': The document is sandboxed and lacks the 'allow-same-origin' flag.` になる。`sessionStorage` も同じ。`srcdoc.ts` は `document.cookie` には代わりを入れているが、`localStorage` には無い。`Object.defineProperty(window, "localStorage", …)` で差し替えはできる。 | Chromium で実行 | 15日目とミニ制作3が、そのままでは書けない（止まる問題）。 |
| B2 | **`<form>` の送信が止められ、`submit` イベントも起きない**（`allow-forms` が無い）。ボタンの `click` と `requestSubmit()` は動くが、送信の手前で止まる。警告はブラウザの開発者用の画面に出るだけで、codeship の出力欄には出ない。 | Chromium で実行 | 「form + submit + preventDefault」は、正しく書いても何も起きない。 |
| B3 | **結果を送ったあとの `console.log` とエラーは、どこにも出ない。** 結果は DOMContentLoaded の 300ms 後に1回だけ送る。親は受け取った時点でメッセージの受け取りをやめる（`settle` で `removeEventListener`）。 | `srcdoc.ts` の `send()` と `run-in-iframe.ts` を読んだ | ボタンを押したあとの動きを、学習者が出力欄で確かめられない。 |
| B4 | **提出のときの実行は、ボタンを押さない。** `workspace.tsx` の `submit()` → `execute()` → `runInIframe` は、読み込んで 300ms 後の結果をそのまま送る。採点はその結果でサーバーが行う。 | コードを読んだ | クリックや入力のあとの動きは、今の仕組みでは判定できない。 |
| B5 | **`html_has` は、JS 欄が動く前の HTML を数える。**（`runLearner` が JS 欄を差し込む直前に `snapshot()`。事実が無いときの `node-html-parser` も元の HTML を読む） | コードを読んだ | JS で作った `li` は `html_has` で数えられない。画面の文字は `text_includes` で見る。逆に「HTML に手で `li` を書いていない」は `html_has` の `max: 0` で確かめられる。 |
| B6 | `alert()` は何もせず `undefined`、`confirm()` は `false` を返す（`allow-modals` が無い）。エラーは出ない。 | Chromium で実行 | ネットのコードを写すと「何も起きない」。保存庫の種にし、解説で一言ふれる。 |

採点の判定についても確かめました（`src/lib/grading/checks.ts`）。
- `css_has` は、ブラウザが読んだ値が空でなければ通る。値そのもの（`flex` かどうか）は見ない。`display: flexbox` はブラウザが捨てるので落ちる。`border: 1px` は正しい書き方として読まれるので通る（線は出ない）。
- `text_includes` は、本文と探す文字の両方で空白をまとめてから「含む」かを見る。順番と数は見ない。表のマスの区切りはタブになり、空白1つとして比べる。
- `console_equals` は、各行の前後の半角の空白を無視する（全角の空白は無視しない）。
- `regex` の `js`・`css`・`html` は、コメントを除いてから探す。YAML では `violated_when: match | no_match` と書く。

B1・B3・B4 は §5.1 で直します。B2 は §8 の2のとおり、`<form>` を教えないことで避けます。

## 4. Approaches（検討した作り方）

### 採用: 「操作の台本」と `localStorage` の代わりを、実行の仕組みに足す（案B、Yuki の決定）
- 課題ファイルに任意の `run_steps`（入力する・押す・読み込み直す）を足す。提出のときの実行だけが台本どおりに操作し、その**あと**の本文と出力を、今の `text_includes` / `console_equals` が判定する。
- iframe の中に、`localStorage` と同じ使い方ができる代わり（メモリ上の箱）を入れる。中身の持ち主は親のページ。
- 結果を送ったあとの `console.log` とエラーも、出力欄に足していく（表示だけ。採点には使わない）。
- 良い点: 判定の種類が増えない。基準の書き方も、保存庫の検証のしかたも1週目と同じ。開発期（親 §8.6、`localStorage` まで）にもそのまま使える。
- 悪い点: 実行の仕組みに手が入る。11日目に間に合うよう、12/20 ごろまでに `main` に入れる必要がある。

### 却下: 実行の仕組みを変えず、読み込み時の動きだけで採点する（案A）
`localStorage` の代わりだけ足し、イベントと保存は `regex`（`addEventListener` や `setItem` を書いたか）と考察だけで見る。`"600" + "150"` が `"600150"` になる、保存のキーを書きまちがえる、などの典型のまちがいを見逃し、`onclick` で正しく書いた人を減点しやすい。計画3がやめた「コードの文字で判定する」方向に戻る。

### 却下: 動きを見る新しい判定の種類を足す（案C）
例: `after_click_text`、`storage_has`。基準ごとに実行が要り、保存の形まで課題文で決めないと書けない。判定の種類が増えると、AI 採点（R2）の手本も増える。

### 却下: `allow-same-origin` または `allow-forms` を付ける
`allow-same-origin` は、学習者のコードが codeship 本体と同じオリジンになり、ログインの情報に触れられる（親 §7.2、`run-in-iframe.ts` のコメントどおり「絶対に付けない」）。`allow-forms` は危険は小さいが、親の「`allow-scripts` だけ」を変えるので、付けない（§8 の2）。

## 5. 何をどう作るか

### 5.1 実行の仕組みに足すもの（計画6b）

#### 5.1.1 操作の台本（`run_steps`）
課題ファイルの任意の項目。並べた順に行います。

```yaml
run_steps:
  - fill: { selector: "#item", value: "ジュース" }   # value を入れ、input と change のイベントを起こす
  - fill: { selector: "#price", value: "150" }
  - click: "#add"                                     # 要素の click()
  - reload: true                                      # 保存の中身を持ったまま、同じコードで読み込み直す
  - wait: 900                                         # 親の側で 900ms 待つ（18日目で追加。1手 2000ms・合計 5000ms まで）
```

- `src/lib/content/schema.ts` の `assignmentFileSchema` に `run_steps`（任意）を足し、`Assignment` に `runSteps?: RunStep[]` を足す。`content:check` で次を確かめる: 1問あたり20手まで、`reload` は3回まで、セレクタは `document.querySelector` と `node-html-parser` の両方で読める、`value` は200字まで。
- **提出のときの実行だけ**で行う。「実行」ボタンでは行わない（学習者の画面が勝手に動くと混乱するため）。提出の結果の上に「採点のために、自動で入力してボタンを押しました」と、台本の中身を日本語で出す。台本の中身は課題文の「確かめ方」と同じにし、学習者が同じことを手でやって確かめられるようにする。
- 進め方:
  1. 1つ目の iframe を今と同じように動かし、最初の結果（300ms 後）を待つ。`dom`（B5 の事実）はこの iframe のものを使う。
  2. 各手を iframe に送り、終わるのを待つ。各手のあと 50ms 待つ。
  3. `reload` は、今の iframe の保存の中身を受け取り、新しい iframe で同じコードを動かし、その最初の結果を待つ。`wait`（18日目で追加。`docs/superpowers/specs/2026-12-09-day18-async-design.md`）は、iframe に何も送らず、その時間だけ待つ。
  4. 最後の手のあと 300ms 待ち、最後の iframe から「今の」`logs`・`errors`・`bodyText` を集める。
  5. 結果: `logs` と `bodyText` は最後の iframe のもの（押したあとの `console.log` も入る）。`errors` は全部の iframe の分をつなぐ（上限は今の200件）。`dom` は 1. のもの。
- セレクタの要素が無いときは、`errors` に「自動の操作: `#add` が見つかりませんでした」を入れ、残りの手を飛ばして 4. に進む。必要な id は `html_has` の基準でも別に確かめる（§5.3）。
- 時間の上限: 台本のある実行は、全体で `RUN_STEPS_TIMEOUT_MS = 10_000`（`src/config/limits.ts` に足す）。時間切れは今と同じく `timedOut: true`。ループの上限（`LOOP_MAX_*`）は、クリックで動く処理にもタスクごとにかかる。
- `RunResult` の形は変えない。サーバー（`request.ts`）と採点（`grade.ts`）は手を入れずに使える。

#### 5.1.2 `localStorage` の代わり
- `collectorScript` の最初で、`window.localStorage` を代わりに差し替える（`document.cookie` と同じやり方。getter で返す）。`sessionStorage` にも、保存しない（その iframe の中だけの）代わりを入れ、写したコードがエラーで止まらないようにする（教えない）。
- 使える操作: `setItem`・`getItem`・`removeItem`・`clear`・`key`・`length`。値は `String(v)` で文字列にする（本物と同じ。オブジェクトを入れると `"[object Object]"` になる。保存庫の大事な種なので本物と同じ動きにする）。無いキーの `getItem` は `null`。Proxy は使わない（`localStorage.foo = "x"` の書き方は、その iframe の中だけに残り、読み込み直すと消える。保存庫の種にする）。
- 大きさの上限: キーと値の文字数の合計 100,000 字、キー200個。超える `setItem` は本物と同じく `QuotaExceededError` を投げる。
- 中身を変えるたびに、iframe は `codeship:storage`（`runId` つき）で中身全体を親に送る。
- **中身の持ち主は親のページ**。親は次の実行のとき、中身を `buildSrcdoc` に渡し、`jsonForScript`（`<` を逃がす）で埋め込む。
  - **学習者の「実行」**: 課題ごとに、親の本物の `localStorage` に、キー `codeship:sandbox-storage:<ユーザーid>:<課題id>` で保存する（計画2 §8 の7と同じ考え方）。ページを閉じても残る。読み書きは try/catch で包み、壊れた中身や上限を超えた中身は捨てて空から始める。
  - 課題画面の実行結果の下に「保存したデータを消す」ボタンを置く。保存した中身があるときだけ出す。
  - **採点の実行は、いつも空の箱から始める。** 本物の `localStorage` を読まず、書きもしない。台本の `reload` の間だけ、親がメモリで中身を受け渡す。同じ提出なら、いつも同じ点になる。
  - 解説の「動かしてみる」も同じ代わりを使う。中身は例ごとにページの中（メモリ）だけに持ち、本物の `localStorage` には書かない。「動かしてみる」を押し直すと残り、ページを閉じると消える。
- 費用は0円。外のサービスも DB も使わない。

#### 5.1.3 結果を送ったあとの出力
- 最初の結果を送ったあとの `console.log`・`console.info`・`console.error`、`error`・`unhandledrejection` を、`codeship:run-log`（`runId` つき）で 100ms ごとにまとめて親に送る。件数と文字数の上限は今の `MAX_ENTRIES`（200）・`MAX_ENTRY_CHARS`（1,000）を、最初の結果と合わせて数える。
- 親は、その iframe が置き換わるか止められるまで受け取り、出力欄に足していく。**採点には使わない**（提出で使うのは §5.1.1 の結果だけ）。

#### 5.1.4 安全のための決まり
- iframe の `sandbox` は `allow-scripts` だけのまま。`allow-same-origin`・`allow-forms`・`allow-modals` は付けない。テストで属性がちょうど `allow-scripts` であることを確かめる。
- 親が受け取るメッセージ（`run-result`・`run-log`・`storage`・手の完了）は、今と同じく `event.source === iframe.contentWindow` と `runId` の一致で確かめる。`storage` は、ふつうのオブジェクトで、キーと値がすべて文字列で、§5.1.2 の上限の中のときだけ受け取る。
- 親から iframe へ送る手のメッセージ（`codeship:run-step`）には `runId` を入れない（学習者のコードも `message` を受け取れるため）。iframe 側は `event.source === parent` のときだけ手を行う。学習者のコードが自分に手を送っても、自分のページが動くだけで害は無い。
- 手を行う関数（`querySelector`・`click`・`dispatchEvent`・`value` の setter）は、今の `querySelectorAll` などと同じく、学習者のコードが動く前に取っておく。
- 本物の `localStorage` に書くのは、課題画面の「実行」のときの、§5.1.2 のキー1つだけ。中身は学習者自身のコードが作ったもので、そのユーザーのブラウザの中にしか残らない。
- 採点はこれまでどおり、ブラウザが送った `RunResult` でサーバーが行う。この計画で、サーバーが受け取るものは増えない。

#### 5.1.5 `<form>` の扱い
- sandbox は変えない。解説と課題では `<form>` を使わず、`<input>` と `<button type="button">` と `click` で書く。開発期のアプリも同じ iframe で動くので、ここで教える形が最後まで使える。
- 14日目の解説に一言書く: 「ネットでは `<form>` と `submit` の書き方もよく見ますが、codeship の実行結果の中では送信が止められていて、何も起きません。ここでは `button` と `click` を使います」。
- 学習者が `<form>` で書いたときに備え、保存庫に種を入れる（台本のあとの `text_includes` に当たる。`explain` で理由を説明する）。

#### 5.1.6 テストと、ほかに直すところ
- 単体テスト: `run_steps` のスキーマ（上限、セレクタ、`reload` の回数）。
- ブラウザのテスト（`tests/browser/runner.spec.ts`）: 代わりの `localStorage` の読み書き・文字列への変換・`null`・上限・`clear`、`sessionStorage` がエラーにならない、`reload` で中身が残る、採点の実行が空から始まる、`fill` と `click`、要素が無いときのエラー、送ったあとの出力、`sandbox` の属性。
- `tests/helpers/browser-runner.ts` の `runFiles` に `runSteps` を渡せるようにし、`tests/browser/mistakes.spec.ts` と `tests/browser/solutions.spec.ts` で `assignment.runSteps` を渡す（`probesFor` と同じ扱い）。
- `scripts/sim/browser.ts`（AI 学習者の試験）も提出のときに `runSteps` を渡す。AI 学習者の試験が終わってから直す。

### 5.2 日ごとの一覧

`order` は、同じ日の解説と課題をまとめた並び順です（計画2と同じ）。

| 日 | order | 種類 | id | 書く場所 | 配点 | 台本 |
|---|---|---|---|---|---|---|
| 7 | 0 | 解説 | day7-form-table | ― | ― | ― |
| 7 | 1 | 課題 | html-03-form | html | 10 | ― |
| 7 | 2 | 課題 | html-04-table | html | 10 | ― |
| 8 | 0 | 解説 | day8-layout | ― | ― | ― |
| 8 | 1 | 課題 | css-03-layout | css | 10 | ― |
| 9 | 0 | 解説 | day9-if | ― | ― | ― |
| 9 | 1 | 課題 | js-04-if | js | 10 | ― |
| 10 | 0 | 解説 | day10-array | ― | ― | ― |
| 10 | 1 | 課題 | js-05-array | js | 10 | ― |
| 10 | 2 | 解説 | day10-review | ― | ― | ― |
| 10 | 3 | 課題 | mini-02-shift | html（3つのタブ） | 20 | ― |
| 11 | 0 | 解説 | day11-object | ― | ― | ― |
| 11 | 1 | 課題 | js-06-object | js | 10 | ― |
| 12 | 0 | 解説 | day12-function | ― | ― | ― |
| 12 | 1 | 課題 | js-07-function | js | 10 | ― |
| 13 | 0 | 解説 | day13-dom | ― | ― | ― |
| 13 | 1 | 課題 | js-08-dom | js | 10 | ― |
| 14 | 0 | 解説 | day14-event | ― | ― | ― |
| 14 | 1 | 課題 | js-09-event | js | 10 | あり |
| 15 | 0 | 解説 | day15-storage | ― | ― | ― |
| 15 | 1 | 課題 | js-10-storage | js | 10 | あり（reload） |
| 15 | 2 | 解説 | day15-review | ― | ― | ― |
| 15 | 3 | 課題 | mini-03-expense | html（3つのタブ） | 20 | あり（reload） |

- 新しい課題は **12問**（合計140点）、新しい解説は **11ページ**。1週目と合わせて課題20問、解説20ページになります。
- 各課題の `lesson` は同じ日の最初の解説（day7-form-table など）。ミニ制作だけはふりかえりの解説（mini-02-shift → day10-review、mini-03-expense → day15-review）。
- 1日2問の日（7・10・15日目）は、1問目を15分ほどの小さい問題にします。10日目と15日目は「解説 → 小さい課題 → ふりかえり → ミニ制作」の順にし、ミニ制作は翌日にずれてもよいと解説に書きます。
- 基準は「〜している／〜していない」の形にそろえ、`deduct` の合計を配点と同じにします。
- 解説の例は本・読書の題材にします（例: 読んだ本の一覧、ページ数の合計、読んだ日）。

### 5.3 課題の詳細

課題文には、計画2のとおり「**書く場所**」「**使う書き方**（解説のどの節か）」「**確かめ方**（番号つき）」を必ず書きます。出力と表示の形は、1文字までコードブロックで示し、空白やコロンを使わない形にそろえます（例: `昼ごはんに600円`、`合計970円`）。金額に `,` は付けません。

`regex` の型は、下の表では正規表現そのものを書きます（表の中の `\|` は `|` のこと。YAML では `\` を2つにする）。「答えの数を手で書いたら減点」は js-02 と同じく `(?<![\w.])数(?![\w.])` の形で探します。繰り返しを使ったかは、`forEach` も認めるため `regex` js `\b(for|while)\s*\(|\.forEach\s*\(`（`no_match` で違反）で見ます（以下「繰り返しの regex」）。

---

#### html-03-form 出費の入力欄を作る（7日目・10点）
- **目標**: `label`・`input`・`button` で、出費を入れる欄を作る。ミニ制作3の入力部分の下準備。
- **書く場所**: HTML タブだけ（`write_in: html`）。
- **初期コード**: html `<h1>出費メモ</h1>\n<!-- ここに書きます -->\n`、css・js は空。
- **課題文の要点**: 「品名」の欄（`id="item"`）、「金額」の欄（`id="price"`、`type="number"`）、「追加」ボタン（`id="add"`、`type="button"`）。それぞれの欄に `label` を付け、文字をクリックすると欄にカーソルが入るようにする（`for` と `id` を合わせるか、`label` で欄をはさむ）。ボタンはまだ押しても何も起きない（14日目に動かす）と書く。
- **確かめ方**: 1. 実行して、欄が2つとボタンが出ることを見る。2. **「金額」の文字をクリックして**、金額の欄にカーソルが入るか見る。3. **金額の欄に `あ` を打ってみる。**
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | has-item | 品名の欄（id が item の input）が無い | 2 | `html_has` `input#item` |
  | has-price-number | 金額の欄が、id が price の数の入力欄（type="number"）になっていない | 2 | `html_has` `input#price[type="number"]` |
  | has-button | id が add のボタンが無い | 2 | `html_has` `button#add, input#add[type="button"]` |
  | label-item | 品名の欄に label が付いていない | 1 | `html_has` `label[for="item"], label #item` |
  | label-price | 金額の欄に label が付いていない | 1 | `html_has` `label[for="price"], label #price` |
  | reflection | 考察が課題と合っていない | 2 | `ai` |

- **考察**: 「確かめ方の 2. と 3. で、何が起きましたか。`label` と `type="number"` は、使う人にとってどう便利ですか。」
- **間違いの種**: `id="Price"`（大文字。has-price-number・label-price）／`for="price"` と `id="Price"` の食いちがい／`type="int"`（has-price-number）／`<input>` に `</input>` を付ける（correct）／`<form>` で囲む（correct。押しても何も起きない）／`button` の `type` を書かない（correct。`<form>` が無いので害が無い）／`label` を使わず文字を並べる（label-*）／`<lable>`（label-*）／全角の `＝`・`”`（属性が読まれない）／`<input type="button" id="add">`（correct）。

#### html-04-table シフトの表を作る（7日目・10点）
- **目標**: `table`・`tr`・`th`・`td` で、シフトの表を作る。
- **書く場所**: HTML タブだけ（`write_in: html`）。
- **初期コード**: html `<h1>12月のシフト</h1>\n<!-- ここに書きます -->\n`。
- **課題文の要点**: 見出しの行（「日付」「時間」の2列、`th`）と、シフト3日分以上（`td`）。「`12/20` と `5時間` のように」と形の例を書き、「この例の日付をそのまま使わず、自分で決めた日を書きます」と添える（r1 F3）。
- **確かめ方**: 1. 実行して、表が出ることを見る。2. **`th` と `td` の文字の見た目のちがいを見る。**
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | has-table | table が無い | 2 | `html_has` `table` |
  | has-th | 見出しのマス（th）が2つ以上ない | 2 | `html_has` `table th`、min 2 |
  | rows | 行（tr）が、見出しの行を入れて4行以上ない | 3 | `html_has` `table tr`、min 4 |
  | td-count | マス（td）が6つ以上ない | 1 | `html_has` `table tr td`、min 6 |
  | reflection | 考察が課題と合っていない | 2 | `ai` |

- ビルダー向け: ブラウザは `tbody` を自動で足すので、`table > tr` は使わない（いつも0になる）。`tr` を書かずに `td` だけ並べても、ブラウザが `tr` を補う。
- **考察**: 「`tr`・`th`・`td` は、表のどこを受け持っていましたか。自分の表を例に説明してください。」
- **間違いの種**: `tr` を書かずに `td` だけ並べる（ブラウザが1行に補う。rows に当たる。Chromium で確かめてラベルを付ける）／`th` を `td` で書く（has-th）／行ごとに `table` を作る（has-th か rows）／`</tr>` の書き忘れ（correct。ブラウザが補う）／`<tabel>`（全部）／列の数が行ごとにちがう（correct）／見出しを `<h2>` で書く（has-th）／課題文の例の日付をそのまま使う（copied。採点は通る）。

#### css-03-layout 入力欄を横一列に並べる（8日目・10点）
- **目標**: `display: flex` と `gap` で横に並べる。表に枠線を付ける。
- **書く場所**: CSS タブだけ（`write_in: css`）。HTML はできあがったものを初期コードに入れる。
- **初期コード**: html に `<div class="row">`（label・input・button）`</div>` と `<table>`（見出しと3行）`</table>`。css `/* ここに書きます */`。
- **課題文の要点**: `.row` に `display: flex;` と `gap: 8px;`（数は自分で決めてよい）。`table`・`th`・`td` に `border`。`.`（ドット）は「class の名前で選ぶ印」と一言で言い換える。
- **確かめ方**: 1. **何も書かずに実行し、縦か横かを見る。** 2. **`display: flex;` だけ足して実行。** 3. **`gap` を足して実行。**
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | row-display | .row に、ブラウザが読める display が無い | 2 | `css_has` `display`、selector `.row` |
  | row-flex | display の値が flex になっていない | 2 | `regex` css `display\s*:\s*(inline-)?flex\b`、no_match |
  | row-gap | ブラウザが読めるすきま（gap か margin）が無い | 2 | `css_has` [gap, column-gap, margin, margin-left, margin-right]（selector なし。子の margin でも認める） |
  | border | ブラウザが読める枠線（border）が無い | 2 | `css_has` [border, border-width, border-style, border-top, border-bottom, border-left, border-right] |
  | reflection | 考察が課題と合っていない | 2 | `ai` |

- **考察**: 「確かめ方の 1.・2.・3. で、並び方とすきまはどう変わりましたか。」
- **間違いの種**: `row { … }`（ドット忘れ。row-display）／`#row`（row-display）／`display: flexbox`（ブラウザが捨てる。row-display。row-flex は通る）／`gap: 8`（単位なし。捨てられる。row-gap）／`display: flex` を `label` や `input` に書く（row-display）／全角の `：`（css_has が落とす）／`border: 1px`（style が無く線が出ないが、border は通る。見逃す例として入れ、`explain` で説明）／`flex-direction: row` だけ書く（row-display・row-flex）／`border-collapse` だけ書く（border）。

#### js-04-if 休憩の時間を決める（9日目・10点）
- **目標**: `if` / `else if` / `else` と比べる記号（`>`、`>=`）。境目の数を考える。
- **書く場所**: JS タブだけ（`write_in: js`）。
- **初期コード**: js `// ここに書きます\n`。
- **課題文の要点**: 「6時間を**超える**と休憩45分、8時間を**超える**と休憩1時間、それ以外は休憩なし」（労働基準法と同じ決まり。「超える」はその数を入れない、と言い換える）。`for` で勤務時間を `5` から `9` まで1ずつ変え、次のとおり表示する。
  ```
  5時間は休憩なし
  6時間は休憩なし
  7時間は休憩45分
  8時間は休憩45分
  9時間は休憩1時間
  ```
- **確かめ方**: 1. 実行して5行を見比べる。2. **`>` を `>=` に変えて実行し、どの行が変わるか見て、元に戻す。**
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | output | 5行が、この形と順番で表示されない | 4 | `console_equals` |
  | uses-if | 条件分岐（if）を使っていない | 2 | `js_uses` [IfStatement, ConditionalExpression] |
  | uses-loop | 繰り返し（for）を使っていない | 1 | 繰り返しの regex |
  | no-hardcode | console.log を4回以上書いている（時間ごとに書き並べている） | 1 | `regex` js `console\.log[\s\S]*console\.log[\s\S]*console\.log[\s\S]*console\.log`、match（if の枝ごとの3回までは認める） |
  | reflection | 考察が課題と合っていない | 2 | `ai` |

- **考察**: 「6時間ちょうどのとき、なぜ『休憩なし』になりましたか。確かめ方の 2. で何が変わったかも書いてください。」
- **間違いの種**: `>=` と `>` の取りちがえ（output）／8 の条件を後ろに書き、9時間が「45分」になる（output）／`=>` と書く（エラーは出ず、条件がいつも「はい」になる。output）／`if (h > 6 && h <= 8)` の別解（correct）／`elseif`（構文エラー）／`else if` を使わず `if` を3つ並べる（9時間が2行出る。output）／`if (h = 9)`（全部1時間。output）／`console.log` の文字の後ろに半角の空白（correct。前後の半角空白は比べない）／全角の空白を入れる（output）／全角の `＞`（構文エラー）／5行を `console.log` で書き並べる（uses-if・uses-loop・no-hardcode）／三項演算子 `? :`（correct）／`const` で書く（correct）。

#### js-05-array 出費の合計を出す（10日目・10点）
- **目標**: 配列、`[番号]`、`length`、`push`、`for` で全部を回して合計する。
- **書く場所**: JS タブだけ（`write_in: js`）。
- **初期コード**:
  ```js
  // 今週の出費（円）
  let prices = [480, 1200, 350];
  // ここに書きます
  ```
- **課題文の要点**: `push` で `900` を足す。`for` と `prices.length` で全部を1行ずつ「円」を付けて表示し、最後に合計を表示する。初期コードの配列は書きかえない。
  ```
  480円
  1200円
  350円
  900円
  合計2930円
  ```
- **確かめ方**: 1. 実行して5行を見る。2. **初期コードの配列に `100` を1つ足して実行し、合計が自動で変わることを確かめてから、元に戻す。**
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | output | 5行が、この形と順番で表示されない | 4 | `console_equals` |
  | uses-push | push で 900 を足していない | 2 | `regex` js `\.push\(\s*900\s*\)`、no_match |
  | uses-loop | 繰り返し（for）を使っていない | 1 | 繰り返しの regex |
  | no-hardcode | 合計の 2930 を自分で計算して書いている | 1 | `regex` js `(?<![\w.])2930(?![\w.])`、match |
  | reflection | 考察が課題と合っていない | 2 | `ai` |

- **考察**: 「確かめ方の 2. で、合計はどうなりましたか。合計を手で書かずに計算させると、どんなときに助かりますか。」
- **間違いの種**: `i <= prices.length`（`undefined円`。output）／`i = 1` から（480 が抜ける。output）／合計の変数をループの中で `let total = 0`（output）／`total = prices[i]`（output）／`push` をループの後に書く（output）／初期配列に `900` を書き足す（uses-push・output）／`console.log("合計", total, "円")`（空白が入る。output）／`console.log(prices)`（output）／`forEach`（correct）／`for...of`（correct）／テンプレート文字列（correct）／`prices.length()`（TypeError。output）／`console.log("合計2930円")`（no-hardcode）。

#### mini-02-shift ミニ制作2: シフト表のページ（10日目・20点）
- **目標**: 2週目の全部（入力欄、表、flex、配列、if、for）を1ページに組み合わせる。
- **書く場所**: 本文の1行目に「この課題は、HTML・CSS・JS の3つのタブに書きます」。`write_in: html`（最初に開くタブ）。
- **初期コード**: html `<!-- ここに書きます -->\n`、css `/* ここに書きます */\n`、js `// 1週間のシフトの時間（初期コードのまま使います）\nlet hours = [5, 7, 4, 9];\n// ここに書きます\n`。
- **課題文の要点**: HTML: 見出し、シフトの表（日付と時間、4日分。時間は配列と同じ 5・7・4・9、日付は自分で決める）、入力欄の行（`div class="row"` の中に label・input・button、まだ動かない）。CSS: `.row` を flex で横に並べる、表に枠線。JS: 配列の時間ごとに休憩を表示し、最後に合計時間を表示する。
  ```
  5時間は休憩なし
  7時間は休憩45分
  4時間は休憩なし
  9時間は休憩1時間
  合計25時間
  ```
- **確かめ方**: 1. HTML を書いて実行。2. CSS を1つ書くたびに実行。3. JS を書いて実行し、出力欄の5行を見る。それから、ページの表の時間と JS の配列 `[5, 7, 4, 9]` を見比べ、同じ時間が2か所に書いてあることを確かめる（考察がこれを聞くため。計画6a Task 4 で足した）。
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | has-rows | 表（table）の行（tr）が、見出しを入れて5行以上ない | 3 | `html_has` `table tr`、min 5 |
  | has-th | 見出しのマス（th）が2つ以上ない | 1 | `html_has` `table th`、min 2 |
  | row-input | .row の中に入力欄（input）が無い | 1 | `html_has` `.row input` |
  | row-button | .row の中にボタン（button）が無い | 1 | `html_has` `.row button, .row input[type="button"]` |
  | row-display | .row に、ブラウザが読める display が無い | 2 | `css_has` `display`、selector `.row` |
  | row-flex | display の値が flex になっていない | 1 | `regex` css `display\s*:\s*(inline-)?flex\b`、no_match |
  | border | ブラウザが読める枠線が無い | 1 | `css_has`（css-03 と同じ一覧） |
  | output | 5行が、この形と順番で表示されない | 3 | `console_equals` |
  | uses-if | 条件分岐（if）を使っていない | 1 | `js_uses` [IfStatement, ConditionalExpression] |
  | uses-loop | 繰り返し（for）を使っていない | 1 | 繰り返しの regex |
  | no-hardcode | 合計の 25 を自分で計算して書いている | 2 | `regex` js `(?<![\w.])25(?![\w.])`、match |
  | reflection | 考察が課題と合っていない | 3 | `ai` |

  （no-hardcode は計画6a Task 4 のコントローラーの決定で足した。`console.log("合計25時間")` と手で書いても2点しか減らないのを防ぐため、js-05 と同じ形にした。2点は output の 5 から移し、合計は20点のまま。）

- **考察**: 「表の時間と、JS の配列の時間を、2か所に書きました。もし時間が変わったら、どこを直す必要がありますか。来週、これをどう楽にできそうか、予想を書いてください。」（3週目の「データから画面を作る」への橋渡し）
- **間違いの種**: js-04・js-05 の種に加えて、配列を `[5, 7, 4, 9, 6]` に書きかえる（output）／JS を HTML タブに書く（output。画面に文字が出る）／JS タブに `<script>` を書く（構文エラー）／CSS タブに `<style>` ごと書く（row-display）／`hour` と書きまちがえる（ReferenceError。output）／合計を if の中で足す（output）／`.row` を `class="Row"` にする（row-*）／見た目は合っているが表が4行（has-rows）。

#### js-06-object 品名と金額の一覧（11日目・10点）
- **目標**: オブジェクト（`{ item: "…", price: … }`）、`.item` での取り出し、オブジェクトの配列、`push` でオブジェクトを足す。
- **書く場所**: JS タブだけ（`write_in: js`）。
- **初期コード**:
  ```js
  let expenses = [
    { item: "昼ごはん", price: 600 },
    { item: "電車", price: 220 },
    { item: "ノート", price: 150 },
  ];
  // ここに書きます
  ```
- **課題文の要点**: `push` で `{ item: "おやつ", price: 130 }` を足す。`for` で全部を「品名に金額円」の形で表示し、最後に合計を表示する。
  ```
  昼ごはんに600円
  電車に220円
  ノートに150円
  おやつに130円
  合計1100円
  ```
- **確かめ方**: 1. 実行して5行を見る。2. **`console.log(expenses[0].price)` を足して実行し、何が出るか見てから消す。**
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | output | 5行が、この形と順番で表示されない | 4 | `console_equals` |
  | uses-push | push でおやつを足していない | 1 | `regex` js `\.push\(`、no_match（計画6c の最終レビューで `\.push\(\s*\{` から広げた。`let snack = {…}; expenses.push(snack);` も正しいため） |
  | uses-dot | 品名や金額を .item / .price で取り出していない | 2 | `regex` js `\.(item\|price)\b\|\[\s*["'](item\|price)["']\s*\]\|\{\s*(item\|price)\s*[,}]`、no_match（分割代入も認める） |
  | no-hardcode | 合計の 1100 を自分で計算して書いている | 1 | `regex` js `(?<![\w.])1100(?![\w.])`、match |
  | reflection | 考察が課題と合っていない | 2 | `ai` |

- **考察**: 「数の配列（10日目）と、オブジェクトの配列（今日）では、1つの出費について持てる情報がどうちがいますか。」
- **間違いの種**: `expenses.price`（`undefined`。output）／`expenses[i]` をそのまま表示（`{"item":…}` の JSON が出る。output）／`{ item: おやつ }`（ReferenceError。output）／`price: "130"`（文字列。合計が `合計970130円` になる。output）／`,` 忘れ（構文エラー）／`:` を `=` で書く（構文エラー）／`total += expenses[i]`（output）／品名と金額の配列を2本作る（output は通る。uses-dot）／`for...of` と分割代入（correct）／`forEach` とアロー関数（correct）／テンプレート文字列（correct）。

#### js-07-function 給料を計算する関数（12日目・10点）
- **目標**: `function` で手順に名前を付ける。引数と `return`。
- **書く場所**: JS タブだけ（`write_in: js`）。
- **初期コード**:
  ```js
  let wage = 1100; // 時給（円）
  let shifts = [
    { date: "12/20", hours: 5 },
    { date: "12/22", hours: 7 },
    { date: "12/24", hours: 4 },
  ];
  // ここに書きます
  ```
- **課題文の要点**: 時間を受け取って給料を返す関数 `pay(hours)` を `function` で作る。`for` の中で `pay(…)` を呼び、日ごとの給料を表示する。合計も `pay` の結果を足して出す。「アロー関数（`=>`）はまだ使いません」と書く。
  ```
  12/20は5500円
  12/22は7700円
  12/24は4400円
  合計17600円
  ```
- **確かめ方**: 1. 実行して4行を見る。2. **`wage` を `1200` に変えて実行し、全部の行が変わることを見てから、元に戻す。**
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | output | 4行が、この形と順番で表示されない | 4 | `console_equals` |
  | defines-pay | function で pay という関数を作っていない | 2 | `regex` js `\bfunction\s+pay\s*\(\|\bpay\s*=\s*function\b`、no_match |
  | uses-return | 関数の中で return を使っていない | 1 | `js_uses` `ReturnStatement` |
  | no-hardcode | 5500・7700・4400・17600 を自分で計算して書いている | 1 | `regex` js `(?<![\w.])(?:5500\|7700\|4400\|17600)(?![\w.])`、match |
  | reflection | 考察が課題と合っていない | 2 | `ai` |

- **考察**: 「確かめ方の 2. で、時給を変えたとき、直したのは何か所でしたか。関数にしておくと、何がうれしいですか。」
- **間違いの種**: `return` を忘れる（`undefined`。output・uses-return）／関数の中で `console.log` だけする（output・uses-return）／`pay` を作ったが使わず `shifts[i].hours * wage` を直接書く（output は通る。採点では見えない。見逃す例として入れ、見落とし一覧に足す）／`function pay() { return hours * wage }`（ReferenceError。output）／`pay(shifts[i])`（`NaN`。output）／アロー関数 `let pay = (hours) => …`（defines-pay。§8 の5の例外）／`let pay = function (hours) {…}`（correct）／関数を呼ぶ場所より後ろに書く（correct。`function` は先に読まれる）／`const`（correct）。

#### js-08-dom 出費の一覧を画面に出す（13日目・10点）
- **目標**: `document.getElementById`、`createElement`、`textContent`、`appendChild`。データから画面を作る。
- **書く場所**: JS タブだけ（`write_in: js`）。HTML は初期コードにあり、書きかえない。
- **初期コード**: html `<h1>出費メモ</h1>\n<ul id="list"></ul>\n<p id="total"></p>\n`。js は js-06 と同じ3件の `expenses` と `// ここに書きます`。
- **課題文の要点**: `for` で、出費ごとに `li` を作って `#list` に入れる（文字は「品名に金額円」）。`#total` の文字を「合計970円」にする（合計は計算する）。HTML タブには手で書き足さない。
- **確かめ方**: 1. 実行して、**実行結果のページ**（出力欄ではない）に3行と合計が出ることを見る。2. **初期コードの `expenses` に1件足して実行し、画面の行が増えることを見てから、元に戻す。**
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | shows-items | 画面に「電車に220円」が出ていない | 3 | `text_includes` |
  | shows-total | 画面に「合計970円」が出ていない | 2 | `text_includes` |
  | no-hand-li | HTML タブに li を手で書いている | 1 | `html_has` `#list li`、max 0（JS が動く前を数えるので、手書きだけに当たる。B5） |
  | no-hand-total | HTML タブに合計の 970 を手で書いている | 1 | `regex` html `(?<![\w.])970(?![\w.])`、match |
  | no-hardcode | JS に合計の 970 を自分で計算して書いている | 1 | `regex` js `(?<![\w.])970(?![\w.])`、match |
  | reflection | 考察が課題と合っていない | 2 | `ai` |

- **考察**: 「確かめ方の 2. で、HTML を書きかえずに行が増えたのはなぜですか。12日目までの `console.log` と、今日の書き方では、文字の出る場所がどうちがいますか。」
- **間違いの種**: `getElementById("#list")`（`null` の TypeError。shows-*）／`getElementByID`（TypeError）／`textcontent`（何も出ない。shows-items）／`appendChild` を忘れる（shows-items）／ループの外で1回だけ `createElement`（最後の1件だけ出る。shows-items）／`innerHTML +=`（correct）／合計を `li` として足す（correct。「合計970円」は出る）／`document.write`（Chromium で確かめてラベルを付ける）／`console.log` だけで画面に出さない（shows-*）／HTML に `<li>` を手書き（no-hand-li）／`forEach`・`for...of`（correct）。

#### js-09-event ボタンで出費を足す（14日目・10点、台本を使う）
- **目標**: `addEventListener("click", …)`、入力欄の `.value`、`Number()` で数にする。
- **書く場所**: JS タブだけ（`write_in: js`）。HTML は初期コードにあり、書きかえない。
- **初期コード**: html は html-03 の入力欄（`#item`・`#price`・`#add`、`type="button"`）と `<ul id="list"></ul>\n<p id="total">合計0円</p>`。js `let expenses = [];\n// ここに書きます\n`。
- **課題文の要点**: 「追加」を押すと、品名と金額を読んで `expenses` に `push` し、一覧（`#list` の中を `textContent = ""` で一度空にして作り直す）と合計を出し直す。金額は `Number(…)` で数にする。作り直す手順は関数 `render` にする（`function` で）。
- **確かめ方**: 1. 実行し、品名に `ジュース`、金額に `150` を入れて「追加」を押す。2. **続けて `パン`・`200` を足し、合計が `合計350円` になることを見る。** 3. **`Number(…)` を外して 1. と 2. をやり、合計がどうなるか見てから、元に戻す。** 押したあとの `console.log` も出力欄に出る（§5.1.3）。
- **台本**（確かめ方の 1. と 2. と同じ）:
  ```yaml
  run_steps:
    - fill: { selector: "#item", value: "ジュース" }
    - fill: { selector: "#price", value: "150" }
    - click: "#add"
    - fill: { selector: "#item", value: "パン" }
    - fill: { selector: "#price", value: "200" }
    - click: "#add"
  ```
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | adds-first | 押したあと、画面に「ジュースに150円」が出ていない | 3 | `text_includes` |
  | adds-second | 2回目に押したあと、画面に「パンに200円」が出ていない | 1 | `text_includes` |
  | total-number | 2回押したあと、画面に「合計350円」が出ていない | 3 | `text_includes`（文字のままつなぐと `合計0150200円` になる） |
  | keeps-add | 「追加」ボタン（id が add）を消したり、id を変えたりしている | 1 | `html_has` `#add` |
  | reflection | 考察が課題と合っていない | 2 | `ai` |

- **考察**: 「確かめ方の 3. で、合計はどう表示されましたか。なぜそうなったのか、`.value` が何を返すかを使って説明してください。」
- **間違いの種**: `Number` を忘れる（`合計0150200円`。total-number）／`.Value`・`.value()`（adds-*）／ボタンの外で `.value` を1回だけ読む（いつも空。adds-*）／一覧を空にせず作り直す（ジュースが2回出るが、`text_includes` では見えない。見逃す例として入れ、見落とし一覧に足す。ミニ制作3の考察で拾う）／`addEventListener("onclick", …)`（何も起きない。adds-*）／`addEventListener("click", render())`（読み込み時に1回だけ動く。adds-*）／HTML を `<form>` で囲み `submit` を使う（B2。adds-*）／`alert` で確かめようとする（B6。correct なら減点なし）／`onclick` 属性や `.onclick =`（correct）／アロー関数（correct）／`innerHTML`（correct）／`parseInt`（correct）。

#### js-10-storage 出費を保存する（15日目・10点、台本と localStorage を使う）
- **目標**: `localStorage.setItem` / `getItem`、`JSON.stringify` / `JSON.parse`、最初の読み込みで `null` のときの扱い。
- **書く場所**: JS タブだけ（`write_in: js`）。
- **初期コード**: html は js-09 と同じ。js は js-09 の模範の形（`expenses`、`render()`、「追加」の処理）を**完成した形で**入れ、`// ここで読み込みます`・`// ここに保存を書きます` の印を2か所に置く（保存だけに集中させるため。15日目の学習者は js-09 をもう提出している）。
- **課題文の要点**: キーの名前は `"expenses"`（同じ名前で保存し、同じ名前で読む）。足すたびに `JSON.stringify(expenses)` を保存する。ページを開いたとき、保存があれば `JSON.parse` で戻して `render()` を呼び、なければ空の配列のまま。
- **確かめ方**: 1. `ジュース`・`150` を足す。2. **もう一度「実行」を押す**（ページを開き直したのと同じ）。ジュースが残っていれば成功。3. **`JSON.stringify` を外して 1. と 2. をやり、どうなるか見てから元に戻す。** 4. 「保存したデータを消す」ボタンで最初に戻せる。
- **台本**: 足す → 読み込み直す → 足す → 読み込み直す。
  ```yaml
  run_steps:
    - fill: { selector: "#item", value: "ジュース" }
    - fill: { selector: "#price", value: "150" }
    - click: "#add"
    - reload: true
    - fill: { selector: "#item", value: "パン" }
    - fill: { selector: "#price", value: "200" }
    - click: "#add"
    - reload: true
  ```
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | restores-first | 読み込み直したあと、「ジュースに150円」が残っていない | 3 | `text_includes` |
  | restores-second | 2回目に読み込み直したあと、「パンに200円」が残っていない | 2 | `text_includes` |
  | total | 最後に「合計350円」になっていない（重なりや文字のつなぎを捕まえる） | 3 | `text_includes` |
  | reflection | 考察が課題と合っていない | 2 | `ai` |

- **考察**: 「確かめ方の 3. で、何が起きましたか。`localStorage` には何を入れられて、なぜ `JSON.stringify` が要るのですか。」
- **間違いの種**: `JSON.stringify` を忘れる（`"[object Object]"` を保存し、読むときに `JSON.parse` の SyntaxError。restores-*・total）／`JSON.parse(null)` の `null` を `expenses` に入れ、次の `push` で TypeError（restores-second・total）／保存と読むキーがちがう（`"expense"`。全部）／保存を `push` の前に書く（1件ずれる。total）／読み込んだあと `render()` を呼ばない（全部）／`setItem("expenses", expenses)`（全部）／`localstorage`（小文字。ReferenceError）／読み込みのたびに中身を `push` で足す（重なる。total）／`localStorage.expenses = …` の書き方（その iframe の中だけに残る。全部）／`sessionStorage`（エラーにはならないが残らない。全部）／`localStorage.clear()` を読み込み時に呼ぶ（全部）／`const` とアロー関数（correct）。

#### mini-03-expense ミニ制作3: 出費メモ（15日目・20点、台本と localStorage を使う）
- **目標**: 基礎期のまとめ。入力 → 一覧 → 合計 → 保存 → 全部消す を、空のページから自分で作る。開発期で作るアプリの小さな見本。
- **書く場所**: 本文の1行目に「この課題は、HTML・CSS・JS の3つのタブに書きます」。`write_in: html`。
- **初期コード**: 3つとも「ここに書きます」のコメントだけ。
- **課題文の要点**: 決まった id（台本が使う）: 品名の欄 `#item`、金額の欄 `#price`、「追加」ボタン `#add`、一覧 `#list`、合計 `#total`、「全部消す」ボタン `#clear`。入力欄とボタンは HTML タブに書く。一覧の1行は「品名に金額円」の1つの文字（`li` など。表のマスに分けない）、合計は「合計◯円」（`,` は付けない）。「全部消す」は、画面と保存の両方を空にする（`removeItem` か、空の配列を保存し直す）。見た目（色、余白、flex）は自由。日付などの項目を足してもよい（1行の中に「品名に金額円」が続けて入っていればよい）。
- **確かめ方**: 1. 2件足す。2. もう一度「実行」を押し、残っているか見る。3. 「全部消す」を押し、もう一度「実行」を押して、空のままか見る。4. 1件足して「実行」を押し、それだけが残っているか見る。
- **台本**（確かめ方をまとめたもの）:
  ```yaml
  run_steps:
    - fill: { selector: "#item", value: "ジュース" }
    - fill: { selector: "#price", value: "150" }
    - click: "#add"
    - fill: { selector: "#item", value: "パン" }
    - fill: { selector: "#price", value: "200" }
    - click: "#add"
    - reload: true
    - click: "#clear"
    - reload: true
    - fill: { selector: "#item", value: "おにぎり" }
    - fill: { selector: "#price", value: "80" }
    - click: "#add"
    - reload: true
  ```
  消すのに失敗すると合計が `合計430円` になり、保存に失敗すると何も残りません。1回の台本で、保存と消すの両方を確かめます。
  （計画6c の最終レビューで変更: `click: "#clear"` の直後に `reload: true` を足した。確かめ方 3.「全部消す → 実行」と同じにし、画面だけ消して保存を消さない誤り（`removeItem` 忘れ・キー違い・`removeitem`）と、`null` を守らない読み込みを、`clear-and-total`・`restores` で捕まえるため。`reload` は3回で上限内、13手。）
- **基準**:

  | id | 条件 | 減点 | 判定 |
  |---|---|---|---|
  | has-item | 品名の欄（id が item）が無い | 1 | `html_has` `#item` |
  | has-price | 金額の欄（id が price）が無い | 1 | `html_has` `#price` |
  | has-add | 追加ボタン（id が add）が無い | 1 | `html_has` `#add` |
  | has-clear | 全部消すボタン（id が clear）が無い | 1 | `html_has` `#clear` |
  | has-style | CSS で、ブラウザが読める見た目を1つも指定していない | 1 | `css_has` [color, background-color, margin, padding, display, border, font-size] |
  | restores | 最後に「おにぎりに80円」が残っていない | 5 | `text_includes` |
  | clear-and-total | 最後に「合計80円」になっていない（消すのに失敗すると 430円） | 5 | `text_includes` |
  | reflection | 考察が課題と合っていない | 5 | `ai` |

- **考察**: 「あなたの出費メモで、データは『配列 → 画面』『配列 → 保存』『保存 → 配列』の順にどう流れていますか。自分のコードの関数や変数の名前を使って説明してください。開発期で作りたいアプリなら、何を足したいですか。」
- **間違いの種**: js-09・js-10 の種に加えて、「全部消す」が画面だけ消して保存を消さない（430円。clear-and-total）／`#clear` のあと `expenses` を空にし忘れる（台本の直しのあとは、消してすぐ読み込み直すので通る。blind-。notes C9）／`localStorage.clear()` と `removeItem`（どちらも correct）／id を class で書く（`class="item"`。has-* と台本のエラー）／`<input type="button" id="add">`（correct）／金額の欄を `type="text"`（correct）／CSS を書かない（has-style）／`<form>` と `submit`（B2。restores・clear-and-total）／一覧を表のマスに分ける（「おにぎり 80円」になり restores。Chromium で確かめる）／`innerHTML`・テンプレート文字列・アロー関数（correct）。

### 5.4 解説（11ページ）
計画2 §5.1 の形（front matter、`try-html` / `try-css` / `try-js`、約2,000字）。各ページの最後に「やってみよう」を置きます。

| id | 日・order | 中身（節） | 気をつけること |
|---|---|---|---|
| day7-form-table | 7・0 | 入力欄（`input`、`type`）／名札（`label`）／ボタン（`button type="button"`）／表（`table`・`tr`・`th`・`td`） | 例は「読んだ本」の入力欄と読書の記録の表。`<form>` は出さない |
| day8-layout | 8・0 | `class` と `.名前` のセレクタ／`display: flex` で横に並べる／`gap`／表の枠線と `border-collapse` | 「class は名札、id は背番号」のたとえ。`border` には線の種類（`solid`）が要る |
| day9-if | 9・0 | もし〜なら（`if`）／そうでなければ（`else`）／もう1つの条件（`else if`）／比べる記号（`>` `>=` `<` `<=` `===` `!==`）／`=` と `===` のちがい | 例は「ページ数で本の厚さを分ける」。境目の数を1つずつ試す例を入れる |
| day10-array | 10・0 | 配列（`[ ]`）／番号は0から／`length`／`push`／`for` で全部回す／合計の作り方 | `i <= length` で `undefined` が出る例を動かして見せる |
| day10-review | 10・2 | 2週目のふりかえり（入力欄・表・flex・if・配列）とミニ制作2の準備 | 3つのタブの役割を表で |
| day11-object | 11・0 | オブジェクト（名前つきの引き出し）／`.名前` で取り出す／オブジェクトの配列／`push` で足す | 出力欄にオブジェクトを出すと `{"…":…}` になる、と実物で見せる |
| day12-function | 12・0 | 関数＝手順に名前を付ける／引数（渡すもの）／`return`（返すもの）／呼ぶ | 料理のレシピのたとえ。`return` を忘れると `undefined`、を動かして見せる。`=>` は「見かけたら同じようなもの」と一言 |
| day13-dom | 13・0 | ページは JS から触れる（DOM を「ページの部品の木」と言い換え）／`getElementById`／`textContent`／`createElement` と `appendChild`／一度空にして作り直す（`textContent = ""`） | `innerHTML` は「見かけたら同じようなもの」と一言だけ |
| day14-event | 14・0 | イベント＝「起きたこと」／`addEventListener("click", 関数)`／`.value` は文字／`Number()`／押すたびに作り直す（`render` 関数） | `<form>` を使わない理由（§5.1.5）。`alert` が codeship では出ないこと（B6）。押したあとの `console.log` が出力欄に出ること（§5.1.3） |
| day15-storage | 15・0 | `localStorage`＝ブラウザの小さなメモ帳／`setItem`・`getItem`・`removeItem`／文字しか入らない → `JSON.stringify`・`JSON.parse`／最初は `null`／「実行」し直しても残る、「保存したデータを消す」ボタン | 例（try-js）でも動く（§5.1.2）。本物のサイトでは閉じても残る、と添える。`sessionStorage` は使わない。この画面では `setItem`・`getItem`・`removeItem` で書くこと（`localStorage.名前 = …`・`localStorage["名前"]`・`sessionStorage` は残らない）をはっきり書く（計画6c の最終レビューで追加。js-10 の restores-first の explain にも1文） |
| day15-review | 15・2 | 基礎期のふりかえり（3週間の全体）／データの流れ（配列 → 画面、配列 → 保存、保存 → 配列）の図／開発期への案内 | ミニ制作3の準備。開発期の企画で使う言葉（入力・一覧・保存）をここでそろえる |

### 5.5 模範解答と間違い方の保存庫
- 12問すべてに模範解答の fixture（`tests/fixtures/solutions/<課題id>.json`）を足す。`solutions.spec.ts` は課題と fixture が1対1であることを確かめるので、課題と同じ PR に入れる。台本のある3問の fixture は、台本のあとの結果を持つ。
- 保存庫は計画2 §5.5 と同じ（各課題30件以上、型は6種以上、correct は2件以上。`npm run mistakes:stats` で確かめる。`npm run mistakes:verify`（Chromium で実行）で正解ラベルを確かめる）。
- 種は §5.3 の各課題の「間違いの種」。**「正しいのに減点されないか」の例（correct）を必ず入れる**: `const`、`forEach`、`for...of`、アロー関数（js-07 以外）、テンプレート文字列、`innerHTML`、`onclick`、`<input type="button">`、`localStorage.clear()`、三項演算子。
- 台本を使う3問（js-09・js-10・mini-03）の保存庫は、計画6b のあとに作る。
- 「採点では見えないまちがい」（一覧の重なり、`border: 1px` で線が出ない、`pay` を作って使わない）は、ラベルどおり「当たらない」として入れ、`explain` で正しい書き方を説明する。`docs/superpowers/notes/2026-12-04-grader-blind-spots.md` にも足す。

## 6. ビルダーに任せること
- `run_steps` の型の名前、手を送るメッセージの細かい形、提出の結果での台本の見せ方。
- 「保存したデータを消す」ボタンと、送ったあとの出力の、画面での見せ方。
- `css_has` の配列に入れるプロパティの細かい一覧（`border-top` などをどこまで入れるか）。
- 解説・課題・保存庫の文章そのもの（Claude が下書き、Yuki が PR で確認）。

## 7. リリース

学習者は 12/18 ごろに7日目、12/22 ごろに11日目に着きます。

1. **計画6a（12/17 までに `main`）: 2週目の教材。** 解説5ページ（day7-form-table、day8-layout、day9-if、day10-array、day10-review）と課題6問（html-03-form、html-04-table、css-03-layout、js-04-if、js-05-array、mini-02-shift）、その模範解答の fixture。**実行の仕組みは変えない。** 保存庫6つは、各課題に学習者が着く前にそろえる。
2. **計画6b（12/20 ごろまでに `main`）: 実行の仕組み。** §5.1 の台本、`localStorage` の代わり、送ったあとの出力、安全の決まり、テスト。教材はまだ足さない。
3. **計画6c（12/22 ごろまでに `main`）: 3週目の教材。** 解説6ページ（day11-object、day12-function、day13-dom、day14-event、day15-storage、day15-review）と課題6問（js-06-object、js-07-function、js-08-dom、js-09-event、js-10-storage、mini-03-expense）、模範解答の fixture、保存庫6つ。

- 各段は別の PR にし、Yuki の確認のあとにマージする。DB の変更と、Yuki が手で実行する作業はない。
- AI 学習者の通し試験を、6a と 6c のあとに1回ずつ回す（`scripts/sim/` の台本対応が入ったあと）。

## 8. Yuki が決めたこと

1. **案Bで作る。** 課題ごとに任意の `run_steps`（入力する・押す・読み込み直す）を足し、提出のときだけ台本どおりに動かす。`allow-scripts` だけの iframe の中に、0円の `localStorage` の代わりを入れる。押したあとの出力とエラーも出力欄に出す（§5.1）。
2. **`<form>` は教えない。** `button` と `click` で教える。sandbox は `allow-scripts` だけのまま（§5.1.5）。
3. **練習の `localStorage` の中身は、課題ごとに親のページの本物の `localStorage` に残す。** ページを閉じても残る。採点の実行はいつも空から始める（§5.1.2）。
4. **課題の分け方は下書きの案のまま、12問。** まとめない（html-04 を mini-02 に、js-10 を mini-03 にまとめることはしない）。1日2問の日は、1問目を小さくして60分に収める。
5. **教える書き方は `let`、番号で回す `for`、`function` の宣言、`createElement` + `textContent`。** `const`・`forEach`・アロー関数・`innerHTML` は使っても減点しない。ただし js-07 は `function` を求める（アロー関数は defines-pay で減点）。

## 9. Claude が決めたこと

1. **計画の名前は「計画6」（6a・6b・6c）。** 計画4・5はすでにある（AI 学習者の試験の道具と、その直し）ため。
2. **繰り返しの基準は `regex`（`for` / `while` / `.forEach(`）で見る。** `js_uses` の ForStatement では `forEach` が減点になり、§8 の5に反するため（js-04・js-05・mini-02）。
3. **条件分岐の基準は IfStatement か ConditionalExpression。** 三項演算子で正しく書いた人を減点しないため。
4. **js-07 は `let pay = function (hours) {…}` も認める。** どちらも `function` を使っている。減点はアロー関数だけ。
5. **html-03 の `label` の基準は、品名と金額の2つに分ける（各1点）。** 1つのセレクタで min 2 にすると、`label` が1つの欄にしか無くても通ることがあるため。
6. **html-03 のボタンは `type="button"` を採点しない。** `<form>` を使わないので `type` が無くても動き、「正しく動くのに減点」になるため。課題文と解説では `type="button"` を教える。`<input type="button">` も認める。
7. **js-08 は `keeps-list` をやめ、合計の手書き（HTML と JS）を1点ずつ見る。** `#list` を消すと shows-items で分かる。手書きの「合計970円」は今の基準では通ってしまうため。
8. **js-09 は `render` を `function` で書くよう課題文で指定し、js-10 の初期コードもその形にする。** 12日目に学んだ形を使い、15日目の土台をそろえるため。採点はしない。
9. **`sessionStorage` にも、保存しない代わりを入れる。** 写したコードが SecurityError で止まらないようにするため。教えない。
10. **`localStorage` の代わりに Proxy は使わない。** 使える操作は `setItem`・`getItem`・`removeItem`・`clear`・`key`・`length`。上限は 100,000 字・キー200個で、超えると `QuotaExceededError`。
11. **台本の上限は 20手・`reload` 3回・全体10秒（`RUN_STEPS_TIMEOUT_MS`）。各手のあと 50ms、最後に 300ms 待つ。** 採点の結果を毎回同じにし、提出を待たせすぎないため。
12. **台本のある実行の結果は、`logs`・`bodyText` が最後の iframe、`errors` が全部の iframe、`dom` が最初の iframe。** `RunResult` の形を変えず、サーバーと DB に手を入れないため。
13. **手のメッセージには `runId` を入れない。** 学習者のコードも `message` を受け取れるため。
14. **「保存したデータを消す」ボタンは、保存した中身があるときだけ出す。** 1〜2週目の課題の画面を変えないため。
15. **mini-03 の入力欄とボタンは HTML タブに書く、と課題文で決める。** `html_has` は JS が動く前の HTML を数えるため（B5）。
16. **リリースの順は 2週目の教材 → 実行の仕組み → 3週目の教材。** 11〜13日目の3問は仕組みに頼らないが、3週目はまとめて出し、レビューを1回にする。
