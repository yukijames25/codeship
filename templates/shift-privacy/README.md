# シフト表（名前を暗号化する形）のひな形

Yuki さん向けの説明書です。学習者に渡す前に、ここを読んで確かめてください。

## 何を守るか

- 名前は、職場の人のブラウザで暗号化（AES-GCM）してから保存します。DB やサーバーには暗号文だけが入ります。
- 鍵は職場の合言葉から作ります（PBKDF2）。合言葉と鍵は、サーバーに一度も送りません。
- 不正アクセスで DB の中身が漏れても、名前は読めません。
- Supabase の RLS（自分の職場の行しか読めない）は、外の人を締め出すためのものです。漏れたときの備えは暗号化が受け持ちます。

## 限界（学習者と職場に伝える）

- 職場の人の端末やアカウントが乗っ取られたら、名前は見える。どの方式でも防げない。
- 合言葉を忘れると、名前を戻せない。人が入れかわるときに合言葉を変えて暗号化し直す手順が要る。
- シフトの日時は平文のまま。要るなら同じしかたで暗号化する。
- 同僚の名前は個人情報。導入の前に、**職場（会社）の許可を取る**。

## ファイルの一覧

| ファイル | 中身 |
| --- | --- |
| `crypto.js` | 鍵づくり・暗号化・復号 |
| `store.js` | 暗号化した名前を保存する層。合言葉の設定・確認・変更 |
| `memory-backend.js` | テスト用の保存先（メモリだけ） |
| `local-backend.js` | ブラウザの localStorage に保存する保存先 |
| `supabase-backend.js` | Supabase に保存する保存先（client は外から渡す） |
| `schema.sql` | Supabase の表と RLS の案（まだ流していません） |
| `demo/` | 動く見本（localStorage で動く） |

## 見本を開く

リポジトリのルートで、静的サーバーを立てます。

```
npx serve templates/shift-privacy
```

表示された URL の `/demo/` を開きます（例: `http://localhost:3000/demo/`）。Python があれば `python3 -m http.server -d templates/shift-privacy` でも構いません。`file://` で直接開くと、ES モジュールが読めないので動きません。

自動で確かめるには、次を実行します。本物のブラウザ（Chromium）で、合言葉の設定から変更までを通します。

```
npm run templates:check
```

## Supabase で使う手順

`schema.sql` は案です。流す前に必ず読んでください。

1. Supabase のプロジェクトを作り、SQL エディタで `schema.sql` を流す。
2. RLS を確かめる。
   - 4 つの表すべてで RLS が有効になっていること（Table Editor に表示される）。
   - 2 人のテスト用ユーザーと 2 つの職場を作り、片方のユーザーでもう片方の職場の行が見えないこと。
   - メンバーでないユーザーが `workspace_members` に自分を足そうとして、断られること。
   - manager でないユーザーが `rotate_workspace` を呼ぶと、エラーになること。
   - スタッフの顔ぶれや `key_version` がずれた `rotate_workspace` が断られること。
3. ログインしたあと、client を渡して使う。

```js
import { createClient } from "@supabase/supabase-js";
import { createSupabaseBackend } from "./supabase-backend.js";
import { setupWorkspace, unlock } from "./store.js";

const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// 最初の manager（店長）: 職場はまだ無いので null を渡す
const backend = createSupabaseBackend(client, null);
const key = await setupWorkspace(backend, passphrase); // サーバーの create_workspace が職場と manager をいっしょにつくる
const workspaceId = backend.getWorkspaceId();          // 合言葉といっしょに、ほかの人へ渡す

// ほかの人（manager に workspace_members へ足してもらったあと）
const mine = createSupabaseBackend(client, workspaceId);
const myKey = await unlock(mine, passphrase);          // 合っていれば鍵、ちがえば null
```

職場の行は直接 insert できません（RLS が断ります）。`create_workspace` を通すと、職場の行と、呼んだ人の manager の行が1つのトランザクションで入ります。SQL エディタ（service role）で職場を入れるときも、`workspace_members` に manager の行を必ず入れてください。manager がいない職場は、だれも合言葉を変えられません。ほかの人は、manager が `workspace_members` に足します。最後の manager を外したり member に下げたりすることは、DB が断ります。

## 合言葉の配り方と変え方

配り方:
- 店長が、直接手渡しするか QR で渡す。メールやチャットには書かない。
- 端末には、本人の操作で保存するだけにする。

変え方（人が入れかわったとき）:
1. 辞めた人を `workspace_members` から外す。
2. manager が、いまの合言葉で入ってから `changePassphrase` を呼ぶ。全員の名前を新しい鍵で作り直し、`rotate_workspace` が1回で置きかえる。途中で失敗したら何も変わらない。
   - 鍵の番号（`key_version`）が変わる。
3. 新しい合言葉を、残る人に手渡しで配りなおす。

注意:
- `rotate_workspace` は何も消しません。読んでから書くまでのあいだにほかの人がスタッフを足した・消した、または先にだれかが合言葉を変えた場合は、エラーで断ります。**読みこみ直して、もう一度 `changePassphrase` を呼んでください**（画面には「もう一度やってください」と出して、再試行のボタンを置くとよい）。
- 合言葉を変えたあと、古い合言葉のままの端末が名前を足そうとすると、DB が断ります（読めない行ができないように）。その端末では、新しい合言葉で入りなおします。
- 合言葉を忘れると、名前は戻せません。

## 学習者が作るところ、Yuki が用意するところ

学習者が作る:
- 画面と機能（スタッフの一覧、シフトの入力・表示）
- 合言葉を配る画面、合言葉を変える画面

Yuki が用意する:
- このひな形（暗号化の部分は初心者には難しいので、ここは触らせない）
- Supabase のプロジェクトと、`schema.sql` を流して RLS を確かめるところ
- 最初の manager（店長）の登録
- 職場の許可を取ったかの確認
