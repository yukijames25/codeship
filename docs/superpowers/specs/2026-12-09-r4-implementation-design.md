# R4 実装期（プロジェクト・公開・ヒント相談）の設計

日付: 2026-12-09 / 決めた人: Yuki（下の「決めたこと」）。細かいところは Claude の判断（【C】の印）。
親設計: `docs/superpowers/specs/2026-12-03-codeship-design.md` §6.3・§6.4・§8.1・§8.3〜§8.6
関係: `docs/superpowers/specs/2026-12-04-shift-app-privacy.md`（名前の暗号化）、`templates/shift-privacy/`

## なぜ
- 学習者（Yuki の友だち）は、開発期にバイト先のシフト管理アプリを作る。店長は導入を歓迎している。
- 完成品は、**職場の人がそれぞれ自分のスマホで URL を開いて見る**（Yuki, 12/9）。データは全員で共有するので、本物の Web アプリとして公開し、DB（Supabase）を使う。
- ガクチカの証拠として、実装の過程（版）と相談の記録、振り返りを残す。

## Yuki が決めたこと
1. **作る場所は A → B。** R4 では codeship の中で書いて codeship から公開する（A）。最後の仕上げに GitHub + Vercel へ引っ越す（B）。B は R4 のあと（手順書と課題）。
2. **お店の Supabase は、学習者が自分の無料アカウントで作る。** 作るときは Yuki が横について、ひな形の SQL を一緒に流す。codeship の Supabase には同居させない。

## 親設計からの変更
- 親設計 §8.6「データの保存は `localStorage` まで」は、**シフト管理のように共有が要るときは、学習者自身の Supabase を使ってよい**に変える（shift-app-privacy の例外を、実装の場所にも広げる）。
- 公開ページは、codeship とは**別のホスト名**で出す（§8.6 の「Cookie を持たないオリジン」を具体化）。
- 公開ページは、さらに1ページずつ CSP の sandbox で開く（12/11 変更。下の「公開ページの出し方」）。

## 目標
- 学習者が、codeship のエディタで複数ファイル（HTML / CSS / JS）のプロジェクトを書き、プレビューで動かせる。
- 「公開」を押すと、ログインなしで開ける URL ができ、職場の人がスマホで開ける。
- 公開したアプリから、学習者自身の Supabase に読み書きできる（supabase-js を CDN から読む）。ブラウザに保存したデータとログイン状態は、読みこみ直すと消える（12/11 変更）。
- 名前の暗号化ひな形（`templates/shift-privacy/`）を、プロジェクトの最初のファイルとして入れられる。
- 実装中に AI に相談でき、AI は**ヒントだけ**を返す。相談の記録はメンターが見られる。
- 振り返りを書いて AI レビューを受けられる。ポートフォリオに成果物をまとめ、Markdown で書き出せる。

## 目標でないこと
- 画像ファイル、npm のパッケージ、ビルド（React など）。HTML / CSS / JS だけ。
- codeship が学習者の Supabase を作ったり、SQL を流したりすること（学習者が Yuki と一緒に手で行う）。
- GitHub / Vercel への引っ越し（B）。R4 のあとに別の設計で扱う。
- 複数の学習者で公開ホストを分けること（後述の「限界」）。

## Anti-goals（動いていても失敗）
- 学習者のコード（公開ページ・プレビュー）から、codeship のログイン情報（Cookie・セッション）に触れられる。
- AI がコードの完成形を書いて渡す。
- 職場の人の名前が、codeship や学習者の Supabase に平文で入る。
- 公開 URL が推測できる（連番・ユーザー名入り）。

## 選んだ構成と、選ばなかった案

### 公開の場所
- **選んだ: 同じ Vercel プロジェクトに、2つ目のホスト名（例 `codeship-apps.vercel.app`）を付け、ホスト名で振り分ける。**【C】 `vercel.app` は Public Suffix List に入っているので、別のサブドメインどうしで Cookie は共有されない。費用 ¥0、デプロイも1つで済む。公開ホストでは `/p/<公開ID>/…` だけを返し、ほかのパスは 404。codeship 側のホストでは `/p/` を返さない。
- 選ばなかった: codeship と同じホストで sandbox iframe に入れる。`allow-same-origin` を付けると codeship と同じオリジンになり危険。
  - 12/9 の時点では「`allow-same-origin` なしでは `localStorage` が使えず、Supabase のログインが毎回切れる」ことも理由にしていた。12/11 に、別のホストに出したうえで sandbox も使うことにした（次の節の「12/11 変更」）。
- 選ばなかった: 別の Vercel プロジェクト。動くが、デプロイと環境変数の管理が2つになる。

### 公開ページの出し方【C】
- 公開ホストで、公開した版のファイルを、そのままのパスで返す（`/p/<公開ID>/index.html`、`/p/<公開ID>/style.css`、`/p/<公開ID>/app.js`）。ブラウザが普通に `<link>`・`<script type="module">`・相対 `import` を解決するので、ひな形の ES モジュールがそのまま動く。
- `/p/<公開ID>` は `/p/<公開ID>/` へ転送し、`index.html` を返す。
- 返すときのヘッダ: 正しい `Content-Type`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`。Cookie は読まず、付けない。公開したファイルには、下の CSP（sandbox）も付ける。中身は `src/lib/project/public-host.ts`（`PUBLIC_FILE_HEADERS`・`publicFileResponse`）。
- 公開ID: 推測されにくいランダム文字列（16 文字以上、URL に使える文字）。「公開をやめる」で無効にでき、もう一度公開すると新しい ID になる。
- 「公開」を押すと、その時点のファイル一式を**新しい版として保存し**（ひとこと「公開」）、その版を公開する。その後の保存は、もう一度「公開」を押すまで反映しない（作業中の壊れた版を職場の人に見せない）。【C】
- 公開ホストの名前は環境変数 `PUBLIC_APP_HOST` で決める。本番は Yuki が Vercel の Domains で `*.vercel.app` の別名を足す（空いている名前を選ぶ）。手元では `127.0.0.1:3000`（`localhost:3000` とは Cookie が別）。`/p/` は、ホスト名が `PUBLIC_APP_HOST` と一致するときだけ返す。【C】
- CSP は、`sandbox` と `frame-ancestors 'none'` だけを付ける。読みこみ先（`script-src`・`connect-src` など）はしぼらない（学習者ごとに Supabase の URL が違うため）。codeship 本体は CORS を開けず、Cookie は SameSite=Lax、Server Actions は Origin を確かめるので、公開ページの JS から codeship の API は使えない。【C】
- **12/11 変更（PR #40、Yuki の判断）: 公開ページを1ページずつ sandbox にする。**
  - なぜ: 公開ホストはどのプロジェクトも同じオリジンなので、あるページの JS が、ほかのページの `localStorage`（Supabase のログイン状態など）を読めた。`window.open` で開いたほかのページを操作することもできた。12/9 の時点では、学習者が1人なので「限界」として受け入れていたが、R4 の中で直すことにした。
  - どうした: 公開したファイルの応答に `Content-Security-Policy: sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads; frame-ancestors 'none'` と `X-Frame-Options: DENY` を付ける。`allow-same-origin` は付けないので、ページごとに別の不透明なオリジン（`window.origin` が `"null"`）になる。`allow-top-navigation` も付けない。
  - 不透明なオリジンの文書は `<script type="module">` と `import` を CORS で読むので、JS の応答にだけ `Access-Control-Allow-Origin: *` を付ける（公開ページは Cookie を使わず、だれでも読める中身なので、漏れるものはない）。
  - 本物の `localStorage`・`sessionStorage`・`document.cookie` は、さわるだけでエラーになる。初心者のコードが落ちないよう、HTML の doctype の直後（無ければ先頭）に小さな script を入れ、メモリ上の代わりにする（`src/lib/project/public-shim.ts`）。`document.cookie` はいつも空。
  - そのため、公開したページでは、ブラウザに保存したデータ（お試しモードのデータ・Supabase のログイン状態）は、読みこみ直すと消える。Supabase に保存したシフトは残る。ログインはページを開くたびに必要。学習者向けには `content/project-templates/shift/guide.yaml` の公開のステップ、Yuki 向けには `docs/setup.md` に書いてある。

### エディタのプレビュー
- 今の基礎期と同じ sandbox iframe（`allow-scripts` だけ）で動かす。複数ファイルは、実行時に1つの `srcdoc` に組み立てる（`<link href>` と `<script src>` を中身に置きかえる）。
- `<script type="module">` と相対 `import` も、プレビューで動くようにする。方法はビルダーに任せる（例: import map で各ファイルを `data:` URL にする）。
- プレビューの `localStorage` は、今の代わりの仕組み（sandbox storage）を使う。Supabase のログインは、プレビューでは記憶されなくてよい（実行のたびにログインし直す）。本番の動きは公開 URL で確かめる。

### プロジェクトとファイル
- 学習者ごとに、開発期のプロジェクトを持つ（R4 では 1 つ。`app_no = 1`。表は複数を持てる形にする）。
- ファイル: 名前は `英数字・-・_・.` とフォルダ1段まで（例 `lib/crypto.js`）。拡張子は `.html` `.css` `.js` だけ。`index.html` は必須。
- 上限【C】: 1 ファイル 100,000 文字、1 プロジェクト 30 ファイル・合計 500,000 文字。
- 書きかけは、基礎期と同じく自動で保存する（版にはしない）。「保存」ボタンを押すと、その時点のファイル一式を**版**として残す。版にはひとこと（任意）を付けられる。
- 版の一覧から、前の版を開いて見られる・その版に戻せる（戻すと、新しい版として残る）。

### シフト管理のひな形から始める
- プロジェクトを作るとき、「空から始める」か「シフト管理のひな形から始める」を選べる。
- **方針（Yuki, 12/9）: codeship は教材。完成品は渡さない。ただし白紙からでもなく、道すじとヒントつきで学習者が作る。**
- ひな形に入れるもの（部品）: `templates/shift-privacy/` の `crypto.js`・`store.js`・`supabase-backend.js`・`local-backend.js`（暗号化と保存の層。初心者には難しく、間違えると危ないため）と、`config.js`（Supabase の URL と公開してよいキー）。
- 画面（`index.html`・`style.css`・`app.js`）はほぼ空。`app.js` には、ステップごとの「ここに書く」の目印コメントだけを置く。
- **作り方の道すじ**: エディタの横に、ステップの一覧を出す（6 前後: 画面の骨組み → お試しモードで合言葉を決める → 名前を足す → 一覧を出す → ログイン → 公開、など）。各ステップに: ゴール・考え方のヒント・使う部品の関数名と渡すもの/返るもの・関係する基礎期の課題・できたと分かること。コードの完成形は書かない。中身は `content/project-templates/shift/guide.yaml`。
- 動く完成版は、メンター用の答え（`templates/shift-app-answer/`）としてリポジトリに置き、学習者の画面には出さない。
- 学習者の Supabase に流す SQL（`schema.sql`）と、Yuki と一緒に作る手順は、`docs/` に手順書として置く（codeship の画面には出さない）。

### ヒント相談（AI）
- 実装中に、画面の横で AI に相談できる。AI は今開いているプロジェクトのファイルを読む（長すぎるときは開いているファイルを優先して切る）。
- 守り方（親設計 §8.3）:
  - システムプロンプトで、コードの完成形を出さない。出してよいのは、考え方・調べるキーワード・エラー文の読み方・基礎期の関係する課題の案内。
  - 応答にコードが一定量以上あれば、表示する前に弾いて、1回だけ作り直させる。それでも多ければ「ヒントにできませんでした」と出す。しきい値【C】: コードブロック（``` で囲まれた部分）の行数の合計が 4 行を超える、または 1 行でも学習者のファイルにない 40 文字以上のコード行がある。
  - 相談の記録（学習者の質問・AI の応答・弾いた応答も）はすべて DB に残し、メンターが見られる。
  - 開発時に、「コードを書かせようとする学習者役」の例（30 件以上）で、コードを出してしまう率を測るスクリプトを作る（R3 の `review:eval` と同じ形）。目標【C】: 出してしまう率 5% 以下。
- 回数: 学習者ごとに、日本時間の 1 日 30 回まで【C】（Groq の無料枠に合わせる）。数えるのは学習者の質問の数（作り直しは数えない）。
- AI の接続先・鍵は R3 と同じ（Groq、`GROQ_API_KEY` はサーバーだけ）。

### 振り返り
- R3 のフェーズの仕組みに「振り返り」（`retro`）を足す。レビュー基準は `content/phases/retro.yaml`。基準の例: 作ったものと作らなかったものを書いている／つまずきと、どう乗り越えたかを1つ以上書いている／AI（codeship の外の AI も）をどう使ったかを書いている／自分の言葉で構成を説明している。
- 振り返りは、プロジェクトを一度でも保存していれば書ける（フェーズの順番は「タスク分解 → 実装 → 振り返り」）。

### ポートフォリオ
- 一画面に: 企画・要件定義・設計・タスク分解・振り返りの最新版、つまずき記録、基礎期の点数の推移、公開 URL、版の数と期間。
- 「Markdown で書き出す」ボタン。PDF はブラウザの印刷に任せる。
- 目的が就活の学習者には、ガクチカ向けの案内（何を話すと伝わるか）を上に出す。

### そのほか（R4 に入れる）
- **今日やること（開発期）:** タスク分解の表（`| 日 | やること | できたと分かること |`）から、タスク分解を最初に保存した日（`phase_artifacts` の phase='tasks' でいちばん古い `created_at`、日本時間）を 1 日目として今日の行を出す。表の「1日目」は実装の最初の日なので、開発期に入った日からは数えない。休んでずれたら、学習者が表を直して保存し直す。開発期に入った日は `profiles.development_started_at` に持つが、ホームでは使わない（`enter_development()` で入れる。もう開発期の人は、最初の成果物の日時か、なければ migration の日時で埋める）。【C】表が読めないときは「タスク分解を開く」を出す。
- **目標の終了日を延ばす:** 学習者がホームから延ばせる。延ばした履歴（いつ・前の日付・新しい日付・理由）を残す。
- **R3 の持ち越し:** `phase_artifacts` への insert を列単位の権限にする（学習者が `id`・`created_at` を自分で決められないように）。

## データ（R4 の migration で足す）
| 表 | 中身 |
|---|---|
| `projects` | id, user_id, app_no, name, files（書きかけ、jsonb）, public_id（null なら非公開）, published_version_id, created_at, updated_at |
| `project_versions` | id, project_id, user_id, files（jsonb）, note, created_at |
| `ai_conversations` / `ai_messages` | 相談ログ（役割・本文・弾いたかどうか・モデル・日時） |
| `target_date_changes` | 延ばした履歴 |
- `phase_artifacts.phase` と `artifact_reviews.phase` の check を作り直して `retro` を足す。
- `profiles.development_started_at`（timestamptz）を足す。
- メンター画面: 学習者の詳細に、プロジェクト（公開 URL、版の一覧、最新の版のファイルを読むだけ）とヒント相談のログを足す。【C】
- RLS は今までと同じ（学習者は自分の行、メンターは全行を読む）。公開ページはサーバーが管理者の鍵で `public_id` から読む（`public_id` が null の行は返さない）。
- DB の変更は新しい migration ファイルにし、Yuki が Supabase の SQL Editor で流す。

## 限界（Yuki に伝える）
- 公開ホストは全学習者で同じオリジンなので、12/9 の時点では、ある公開アプリが別の公開アプリの `localStorage` を読めた。12/11 に、1ページずつ sandbox にして直した（PR #40、「公開ページの出し方」の「12/11 変更」）。
- その代わり、公開したページでは、ブラウザに保存したデータと Supabase のログイン状態が、読みこみ直すと消える。ログインを残したくなったら、B（GitHub + Vercel、自分のホスト）に引っ越す。
- 公開ページの中身は、学習者が書いたもの。codeship は中身を検査しない。
- anon key は公開してよい鍵だが、学習者の Supabase の RLS が正しいことが前提。ひな形の `schema.sql` を使う。

## 段階（R4 の中の順番）【C】
1. **R4a**: プロジェクト（ファイル・書きかけ・版）、プレビュー（複数ファイル・ES モジュール）、公開ホスト、シフト管理のひな形、学習者の Supabase 手順書、R3 の持ち越し。
2. **R4b**: ヒント相談（AI・コード検出・ログ・メンター画面・学習者役での測定）。
3. **R4c**: 振り返り、ポートフォリオ、今日やること、終了日を延ばす。

## 作る人に任せること
- 画面の細かい配置、ファイル一覧の UI、モジュールのプレビューでの解決方法、版の差分の見せ方（なくてもよい）、ヒント相談のプロンプトの文面。
