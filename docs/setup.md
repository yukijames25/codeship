# codeship 本番準備の手順

この手順は、Yuki のパソコンの Claude（Claude in Chrome）にそのまま渡して実行してもらう想定で書いています。

**守ること**
- APIキー・パスワードは、チャットやファイル、GitHub に書かない。ブラウザ上で Vercel の環境変数に直接入れる。
- 迷ったら止めて Yuki に聞く。課金プランへの切り替えはしない（すべて無料プラン）。

---

## 第1部（今すぐできる）　完了（2026-12-03）

Vercel の URL は `https://codeship-ten.vercel.app`。第4項の表のうち上の4つ（`NEXT_PUBLIC_SUPABASE_URL`・`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`・`SUPABASE_SECRET_KEY`・`NEXT_PUBLIC_SITE_URL`）は Production と Preview に設定済み、Supabase の Site URL と Redirect URLs も設定済みです。

> **まだやっていないこと（2026-12-10 追加）: `CRON_SECRET` を足す。** 第1部のあとに追加した5つ目の環境変数で、まだ入っていません。入れるまでは毎日の自動アクセスが 401 で断られ、Supabase の一時停止を防げません。次の順で行う。
> 1. Vercel の Project → Settings → Environment Variables で `CRON_SECRET` を足す。値は第4項の表のとおり自分で作った長いランダムな文字列、Environment は **Production だけ**。
> 2. 第8項の手順で再デプロイする。
> 3. 次の日に、Vercel の Project → Settings → Cron Jobs（または Logs）で `/api/keepalive` が 200 で終わっているかを確かめる（401 なら値か Environment がちがう）。
>
> 終わったら、Yuki に「CRON_SECRET 完了」と伝える。値そのものは伝えない。

### 1. Supabase のプロジェクトを作る

1. https://supabase.com/dashboard を開き、「New project」を押す。
2. 設定:
   - Name: `codeship`
   - Database Password: 「Generate a password」で自動生成する（控えは Yuki のパスワード管理に。チャットに出さない）
   - Region: **Northeast Asia (Tokyo)**
   - Plan: Free
3. 作成が終わるまで待つ（1〜2分）。

### 2. Supabase の認証設定

1. 左メニュー「Authentication」→「Sign In / Providers」（または「Settings」）を開く。
2. **「Allow new users to sign up」を OFF** にして保存する（学習者は招待制のため）。
3. 「Email」プロバイダーは ON のままにする。「Confirm email」は ON のままでよい。
4. **リンクの有効期限を24時間にする**（2026-12-03 追加。第1部を終えたあとでも、学習者を招待する前に必ずやる）:
   - 同じ「Authentication」→「Sign In / Providers」→「Email」を開き、**「Email OTP Expiration」を `86400`（秒＝24時間）** にして「Save」を押す。
   - 名前や場所が違うときは、近くの「OTP Expiration」「Mailer OTP Expiration」「Email OTP Expiry」のような、メールのリンク・コードの有効期限（秒）の欄を探す。`86400` が上限。
   - Supabase の既定は `3600`（1時間）。このままだと、LINE で送った招待リンクを学習者がその日の夜や翌日に開いたときに「無効か期限切れ」になる。
   - 招待リンクとパスワード再設定リンク（第10項）の両方の有効期限が、この値になる。

### 3. Supabase のキーを確認する（コピーは Vercel に貼るときだけ）

1. 左下「Project Settings」→「API Keys」（または「Data API」）を開く。
2. 次の3つの場所を確認する。
   - Project URL（`https://xxxx.supabase.co`）
   - Publishable key（`sb_publishable_...`。古い画面では anon public key）
   - Secret key（`sb_secret_...`。古い画面では service_role key）。**これは絶対に外に出さない**

### 4. Vercel にプロジェクトを作る

1. https://vercel.com/new を開き、GitHub の `yukijames25/codeship` を「Import」する。
2. Framework Preset は「Next.js」（自動で選ばれる）。Root Directory はそのまま。
3. 「Environment Variables」に次の5つを入れる（上の4つは第3項の値をそのままコピーして貼る）。

| Name | Value |
|------|-------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase の Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase の Publishable key |
| `SUPABASE_SECRET_KEY` | Supabase の Secret key |
| `NEXT_PUBLIC_SITE_URL` | いったん `https://codeship.vercel.app` のように仮の値（第5項で正しい値に直す） |
| `CRON_SECRET` | 自分で決めた長いランダムな文字列（例: 手元で `openssl rand -hex 32` を実行して出た値）。どこにもコピーして残さず、Vercel にだけ直接入れる。開発側に伝えたりチャットに書いたりする必要もない。Environment は **Production だけ** にする |

   - `CRON_SECRET` は、Supabase の一時停止を防ぐための毎日の自動アクセス（`vercel.json` の cron が 1 日 1 回 `/api/keepalive` を呼ぶ）の鍵。入れないと自動アクセスは 401 で断られ、一時停止を防げない。あとから足したときは第8項の手順で再デプロイする（第1部をもう終えているときは、上の「まだやっていないこと（2026-12-10 追加）」の手順で足す）。
   - 動いているかは、Vercel の Project → Settings → Cron Jobs（または Logs）で `/api/keepalive` が毎日 200 で終わっているかで確かめる。

4. 「Deploy」を押す。第1部をやった時点（2026-12-03）では main にまだアプリが無かったので、表示が空でも問題なかった。
5. デプロイ後に表示される URL（例 `https://codeship-xxxx.vercel.app`）を控える。

### 5. URL をそろえる

1. Vercel の Project → Settings → Environment Variables で `NEXT_PUBLIC_SITE_URL` を第4項で控えた URL に直す（末尾の `/` は付けない）。
2. Supabase の「Authentication」→「URL Configuration」で:
   - Site URL: 同じ URL
   - Redirect URLs に `<その URL>/**` を追加
3. Vercel の Project → Settings → Git で「Production Branch」が `main` になっていることを確認する（第1部をやった時点では、アプリは開発用ブランチで作成中だった。main への反映はいつも Yuki の確認後）。

ここまで終わったら、Yuki に「第1部完了」と伝える。

---

## 第2部（データベースの準備ができたら。開発側から連絡します）

### 6. データベースを作る（1回だけ）

1. Supabase の「SQL Editor」→「New query」を開く。
2. リポジトリの `supabase/migrations/20261203000000_r1_core.sql` の中身を全部貼って「Run」する。
   - **1回だけ実行する**（2回目はエラーになる。エラーが出たら止めて Yuki／開発側に連絡）。
3. 「Table Editor」に `profiles` `drafts` `submissions` `stumbles` の4つが出ていることを確認する。

### 6-2. 開発期のテーブルを足す（R3 のとき1回だけ）

R1 のデータベースを作ったあとに、R3 の分を足す。追加だけなので、これまでのデータは変わらない。

1. Supabase の「SQL Editor」→「New query」を開く。
2. リポジトリの `supabase/migrations/20261209000000_r3_development.sql` の中身を全部貼って「Run」する。
   - **1回だけ実行する**（2回目はエラーになる。エラーが出たら止めて Yuki／開発側に連絡）。
3. 「Table Editor」に `phase_artifacts` と `artifact_reviews` が出ていることを確認する。

### 6-3. 実装期のテーブルを足す（R4 のとき1回だけ）

R3 の分（6-2）を流したあとに、R4 の分を足す。これまでのデータは消えない
（`profiles` に「開発期に入った日時」の列が増え、もう開発期の人は最初の成果物の日時で埋まる）。

1. Supabase の「SQL Editor」→「New query」を開く。
2. リポジトリの `supabase/migrations/20261210000000_r4_implementation.sql` の中身を全部貼って「Run」する。
   - **1回だけ実行する**（2回目はエラーになる。エラーが出たら止めて Yuki／開発側に連絡）。
   - 6-2 をまだ流していないときは、先に 6-2 を流す。
3. 「Table Editor」に `projects` `project_versions` `ai_conversations` `ai_messages` `target_date_changes` の5つが出ていることを確認する。

### 6-4. AI ヒントの弾いた応答を学習者から隠す（R4b のとき）

6-3 を流したあとに足す。AI ヒントがコードを書きすぎて弾いた応答を、学習者が Supabase から直接読めないようにする。
メンターは今までどおり全部読める。データは変わらない。

1. Supabase の「SQL Editor」→「New query」を開く。
2. リポジトリの `supabase/migrations/20261211000000_r4b_hide_rejected_hints.sql` の中身を全部貼って「Run」する。
   - これは**2回流しても大丈夫**（前の決まりを消してから作り直す）。
   - 6-3 をまだ流していないときは、先に 6-3 を流す（流していないとエラーになる）。
3. 「Authentication」→「Policies」の `ai_messages` に「ai_messages: 自分の弾いていない行かメンター」が1つだけあり、
   「ai_messages: 自分かメンターが読める」が無くなっていることを確認する。

### 6-5. エラーの記録を足す（error_logs。都合のよいときに）

学習者が「保存できなかった」「AI が答えなかった」と言ってきたときに、メンターがあとから理由を調べられるようにする。
サーバーで失敗したときの理由（AI の 429・鍵が無い・時間切れ、DB のエラーコードなど）が `error_logs` に残り、
`/mentor/learners/<学習者のid>` の「最近のエラー」に新しい 20 件が出る。学習者のコードや質問の文は残さない。

**流す前でもアプリはふつうに動く。** 流していないあいだは、記録を書けないだけで（Vercel の Logs に `error_logs insert failed` と出る）、
学習者の画面には何も出ず、メンターの画面にも「最近のエラー」の欄が出ない。急がなくてよい。

1. 6-4 までを流したあとに、Supabase の「SQL Editor」→「New query」を開く。
2. リポジトリの `supabase/migrations/20261212010000_error_logs.sql` の中身を全部貼って「Run」する。
   - これは**2回流しても大丈夫**（あれば作らない・決まりは消してから作り直す。記録は消えない）。
   - 6-3 をまだ流していないときは、先に 6-3（と 6-4）を流す。
3. 「Table Editor」に `error_logs` が出ていて、「Authentication」→「Policies」の `error_logs` に
   「error_logs: メンターだけが読める」が1つだけあることを確認する（学習者は読めない。書けるのはサーバーだけ）。
4. 古い記録はひとりでには消えない。ときどき（月に1回ほど）SQL Editor で次を流し、30日より前の記録を消す。
   ```sql
   delete from public.error_logs where created_at < now() - interval '30 days';
   ```

### 7. メンター（Yuki）のアカウントを作る

1. 「Authentication」→「Users」→「Add user」→「Create new user」でメールとパスワードを入れ、「Auto Confirm User」を ON にして作る。パスワードはチャットに出さず、Yuki が自分で入力する。
2. SQL Editor で次を実行する。`<Yukiのメール>` の部分は、Yuki 本人が自分のメールに書き換える（文書やチャットには本物のメールを書かない）。
   ```sql
   update profiles set role = 'mentor', display_name = 'Yuki'
   where id = (select id from auth.users where email = '<Yukiのメール>');
   ```

### 8. 再デプロイする（環境変数を変えたあと）

`NEXT_PUBLIC_*` の値はビルド時に埋め込まれるため、環境変数を追加・変更したら再デプロイが必要。Vercel の Project → Deployments → 一番上（最新）のデプロイの「…」→「Redeploy」を押し、完了を待つ。

### 9. 学習者を招待する前に、本番で通し確認をする

**この項目は、Yuki がアプリを確認して main にマージしたあとに行う。** Vercel の本番（Production Branch）は `main` なので、マージして本番のデプロイが終わるまで `https://codeship-ten.vercel.app` にはアプリが出ない。開発用ブランチの Preview の URL は、Vercel の Deployment Protection（既定で ON）でログインが必要になり、通し確認のプログラムからは開けない。Preview で試したいときだけ、Vercel の Project → Settings → Deployment Protection を一時的に OFF にし、終わったら ON に戻す（その場合は下の `E2E_BASE_URL` を Preview の URL にする）。

1. **テスト用の学習者を作る**: Supabase の「Authentication」→「Users」→「Add user」→「Create new user」で、テスト用のメールとパスワードを入れ、「Auto Confirm User」を ON にする。
2. **通し確認を流す**（クラウドの Claude セッションから）:
   - Yuki がクラウドセッションに伝えるのは、テストアカウントの**メールだけ**。パスワードはチャットに書かない。Yuki が自分の側で環境変数 `E2E_PASSWORD` に設定しておき、セッションは「設定されているか」を確認するだけにする。
   - 流すコマンド: `E2E_BASE_URL=https://codeship-ten.vercel.app E2E_EMAIL=<テストのメール> npx playwright test tests/browser/smoke.spec.ts`
   - 「ログイン → 解説ページ（動かしてみる） → 課題一覧 → js-01-loop → 入力 → 実行 → 提出 → 暫定 20/20点」が PASS すれば OK。
3. **クラウドセッションからサイトに届かないとき**は、Yuki が手で確認する: テスト学習者でログイン → 解説『プログラミングって何？』を開いて『動かしてみる』を押すと、ボタンの下の灰色の欄に「ページの準備ができました」と出て、その下に「ねこカフェ」のページが表示されること → 課題「1から10までを表示する」（js-01-loop）を開く → JS タブに `for(let i=1;i<=10;i++){console.log(i)}` を貼る → 「実行」→ 考察を一言書く → 「提出」→ 「暫定 20/20点」が出ること。
4. **後片付け**: 「Authentication」→「Users」でテストユーザーを削除する。提出・下書き・つまずきは、ユーザーの削除と一緒に自動で消える（`profiles` は `auth.users` から、他のテーブルは `profiles` から連鎖削除される）。
   - （任意）テストユーザーを残したまま、データだけ消したいとき。`<テストのメール>` は Yuki が書き換える。
     ```sql
     delete from submissions where user_id = (select id from auth.users where email = '<テストのメール>');
     delete from drafts where user_id = (select id from auth.users where email = '<テストのメール>');
     delete from stumbles where user_id = (select id from auth.users where email = '<テストのメール>');
     ```
   - この SQL で消えるのは、基礎期（課題・つまずき）のデータだけ。テストユーザーを開発期に進めたときは、SQL で一部だけ消そうとせず、ユーザーを削除して（開発期のデータもいっしょに消える）新しく作り直す。
5. （開発側の確認）`tests/browser/project.spec.ts` は、実装の画面の書きかけ・版・公開を実際に書きかえる。開発期に進めた使い捨てのテストアカウントでだけ流し、本番の学習者のアカウントでは流さない（使い方はファイルの先頭に書いてある）。

### 10. 学習者を招待する

1. codeship にメンターでログインし、`/mentor/invite` で メール・表示名・目的（就活）・開始日（2026-12-11）を入れる。
2. 出てきた URL を LINE で送る。
   - リンクの有効期限は24時間（第2項の4で `86400` 秒に設定した場合。設定していなければ1時間）。リンクは1回だけ使える。期限が切れたら、同じメールでもう一度招待すると新しいリンクが出る（承諾前なら、再招待で新しいリンクに置き換わる）。
   - リンクを開くと「招待を受ける」ボタンのページが出る。ボタンを押すまで招待は使われないので、LINE のリンクプレビューで消費されることはない。
   - メンターがログインしたままリンクを開くと、「いま ○○ でログイン中です」と出てボタンは押せない（試しに押してアカウントが入れ替わらないように）。テストするときは、ログアウトするか別のブラウザ（シークレットウィンドウ）で開く。

### 11. 学習者がログインできなくなったとき（パスワードを忘れた・パスワードを決める前に画面を閉じた）

**学習者のユーザーを削除して招待し直さないこと。** 削除すると、その学習者の下書き・提出・つまずきの記録がすべて一緒に消える。

1. codeship にメンターでログインし、`/mentor` の一覧から学習者を開く。名前の下に、登録のメールと招待の状態（承諾済み・未承諾）が出る。
2. 承諾済みなら「パスワード再設定リンクを作る」を押す。メールアドレスを打ち直さなくてよい（打ちまちがいで別の人を招待してしまうことがない）。
   - 未承諾（招待リンクをまだ開いていない）ときはこのボタンは出ない。第10項のとおり、同じメールでもう一度招待する。
   - 学習者の画面を開けないときは、これまでどおり `/mentor/invite` に学習者の**登録済みのメールアドレス**を入れて「招待リンクを作成」を押してもよい（見出しが「パスワード再設定リンクができました」になる。表示名などは何でもよく、プロフィールは変わらない）。
3. そのリンクを LINE で学習者に送る。学習者がリンクを開いて「パスワードを再設定する」を押すと、新しいパスワードを決める画面に進む。記録はそのまま残る。
   - 有効期限・1回だけ使えること・リンクプレビューで消費されないことは、招待リンクと同じ。

---

## 第3部（R3: AI レビューを使うとき）

開発期の企画〜タスク分解では、保存した文章を AI（Groq）がレビューします。キーが無くてもアプリは動き、レビューは「いまは AI のレビューを受けられませんでした。先に進めます」となります。

### 12. Groq の API キーを作る（無料）

1. https://console.groq.com を開き、アカウントを作ってログインする（無料プラン。課金の設定はしない）。
2. 左メニュー「API Keys」→「Create API Key」を押す。名前は `codeship` などにする。
3. 表示されたキー（`gsk_...`）は、**この画面でしか見られない**。チャットやファイル、GitHub には貼らず、そのまま次の第13項で Vercel に貼る。控えは Yuki のパスワード管理に。

### 13. Vercel に `GROQ_API_KEY` を入れて、再デプロイする

1. Vercel の Project → Settings → Environment Variables を開く。
2. 次を追加する。**Production と Preview の両方**にチェックを入れる。`NEXT_PUBLIC_` は付けない（ブラウザに出さないため）。

| Name | Value |
|------|-------|
| `GROQ_API_KEY` | 第12項のキー |

3. **環境変数を足しただけでは、いま動いているアプリには入らない。** 第8項と同じ手順で再デプロイする（Deployments → 最新の「…」→「Redeploy」）。または、次のデプロイ（ブランチへの push など）から使われる。
4. 確かめ方:
   - まず: codeship にメンターでログインし、進捗ページ（`/mentor`）の右上の「AI の接続を確かめる」（`/mentor/ai-check`）を開いて、ボタンを押す。AI に短い依頼を1回だけ送って、つながるかを見る。
   - （任意）学習者（テスト用）で開発期のフェーズを開き、文章を保存して「AI にレビューしてもらう」を押す。基準ごとの「できている」「直すとよい」が出れば OK。

### 14. （必要なときだけ）モデルや送り先を切り替える

ふだんは何もしなくてよい。Groq のモデルが終了したときなどに、Vercel の環境変数で切り替えられる（足したら第8項の再デプロイ）。

| Name | 入れないときの値 | 使いどころ |
|------|------------------|------------|
| `AI_REVIEW_MODEL` | コードの既定値（`src/lib/review/client.ts`） | Groq のモデル一覧にある別のモデル名にする |
| `AI_HINT_MODEL` | `AI_REVIEW_MODEL` と同じ | ヒント相談だけ別のモデルにする。Groq の無料枠はモデルごとに別なので、レビューと 1 日の枠を分け合わずに済む（`docs/capacity.md`） |
| `AI_REVIEW_URL` | `https://api.groq.com/openai/v1/chat/completions` | 同じ形（OpenAI 互換）の別の送り先にする |

### 15. Groq の利用条件を確かめる（Yuki）

企画などの文章（レビュー）と、ヒント相談の質問・プロジェクトのファイルが Groq に送られます。送ったデータがどう扱われるか（保存されるか、学習に使われるか）を、Yuki が読んで確かめてください。

- プライバシーポリシー: https://groq.com/privacy-policy
- 送ったデータの扱い: https://console.groq.com/docs/your-data

| 確かめたこと | 確認日 | メモ |
|--------------|--------|------|
| 入力データの保存と、学習に使われるか | （未確認） | |
| 学習者の画面の注意書き（同僚の実名を書かない）で足りるか | （未確認） | |

### 16. （開発側）AI レビューの質を測る

`npm run review:eval` で、問題集（`content/phases/evals/`）の例をレビューさせ、基準ごとの一致率を出す。`GROQ_API_KEY` が無い環境では「飛ばします」と出て終わる。`-- --phase plan` で1フェーズだけ測れる。キーは安全な入力欄から入れてもらい、チャットには貼らない。

---

## 第4部（R4: 学習者のアプリを公開するとき）

学習者が「公開」を押したアプリは、codeship とは**別のホスト名**（公開ホスト）の `https://<公開ホスト>/p/<公開ID>/` で見られます。codeship のログイン（Cookie）と混ざらないように、ホスト名を分けています。`PUBLIC_APP_HOST` が無いあいだは、公開ページはどれも「Not Found」になります（codeship 本体はふつうに動きます）。

### 17. Vercel の Domains で公開ホストの別名を足し、`PUBLIC_APP_HOST` を入れて再デプロイする

1. Vercel の Project → Settings → Domains → 「Add Domain」を開く。
2. `codeship-ten-pub.vercel.app` のように、**`.vercel.app` で終わる空いている名前**を入れて追加する（使われている名前はエラーになるので、別の名前にする）。「Redirect to …」は選ばず、Production（本番）につなぐ。
3. Project → Settings → Environment Variables で次を追加する。`NEXT_PUBLIC_` は付けない。値は `https://` も末尾の `/` も付けず、ホスト名だけにする。

| Name | Value |
|------|-------|
| `PUBLIC_APP_HOST` | 第2項で足した名前（例 `codeship-ten-pub.vercel.app`） |

   **注意**: `PUBLIC_APP_HOST` は codeship 本体のホスト（`NEXT_PUBLIC_SITE_URL` のホスト。例 `codeship-ten.vercel.app`）と**必ず別の名前**にする。同じ名前を入れると、codeship は設定の誤りとみなして公開ページを出さず（「公開」も「公開の準備ができていません」で断る）、Vercel の Logs に `PUBLIC_APP_HOST is the same as the NEXT_PUBLIC_SITE_URL host` と記録する。

4. 第8項と同じ手順で再デプロイする。
5. 確かめ方:
   - `https://<公開ホスト>/login` を開くと「Not Found」になる（公開ホストでは codeship の画面は出ない）。
   - 学習者（テスト用）でプロジェクトを「公開」し、出てきた URL を開くとアプリが表示される。
   - codeship 本体の URL（`https://codeship-ten.vercel.app/p/<公開ID>/`）では「Not Found」になる。
- 公開ページは1ページずつ sandbox（ほかのページと別の、名前の無いオリジン）で開く。ほかの人の公開ページから、保存したデータやログイン状態を読まれないようにするため。
  そのため、公開したページでは、ブラウザに保存したデータ（お試しモードのデータ・ログイン状態）は読みこみ直すと消える。Supabase に保存したシフトは残る。ログインは開くたびに必要（学習者に聞かれたら、こう伝える）。
- 手元（開発側）では `.env.local` に `PUBLIC_APP_HOST=127.0.0.1:3000` を入れ、`http://127.0.0.1:3000/p/<公開ID>/` で開く（codeship 本体は `http://localhost:3000`。Cookie が別になる）。

### 18. 学習者の公開ページを急いで止めるとき

公開ページに本名や別のプロジェクトのキーなど、見られては困るものが出ていたとき。

1. まず学習者に、プロジェクトの画面で「公開をやめる」を押してもらう。
2. 学習者に連絡がつかないときは、メンターで `/mentor/learners/<学習者のid>` を開き、「プロジェクト」の欄の「公開を止める」を押す。確認のあと、公開ページは「Not Found」になる。
   - ボタンが使えないときは、Supabase の SQL Editor で次を実行する（id は `/mentor/learners/<id>` の URL の部分）。
     ```sql
     update public.projects set public_id = null, published_version_id = null where user_id = '<学習者のid>' and app_no = 1;
     ```
3. それでも足りないとき（全員の公開ページを止めたい）は、Vercel の `PUBLIC_APP_HOST` を消して再デプロイする（第8項）。公開ページはどれも「Not Found」になる。
4. 学習者は「公開」をもう一度押せば公開できる（URL は新しくなる）。なぜ止めたかを学習者に伝える。

---

## 第5部（開発期: シフト管理アプリを作るとき）

ここには道しるべだけを書く。中身はそれぞれの文書を見る。

- 前もって読む: `templates/shift-privacy/README.md`（名前を暗号化する仕組みと限界）。
- 学習者の Supabase を作る: `docs/shift-supabase-setup.md`。学習者が「Supabase でログインする、のステップに入ります」と伝えてきたら、学習者といっしょに進める（道すじのお試しモードのステップが終わったあと、「Supabase でログインする」のステップの前）。使うのは**学習者自身の無料の Supabase**。codeship の Supabase には入れない。
- メンター用の答え: `templates/shift-app-answer/README.md`。**学習者には見せない。**

---

## 補足

- **Secret key の更新（都合のよいときに）**: 画面に一度表示されたので、入れ替えておくと安心。Supabase で新しい Secret key を発行 → Vercel の `SUPABASE_SECRET_KEY` を置き換え → 再デプロイ（第8項）→ 古いキーを削除、の順。
- **学習者から「うまくいかなかった」と連絡が来たとき**: まず `/mentor/learners/<学習者のid>` の「最近のエラー」を見る（6-5 を流したあと）。
  そこに無いときや、画面に「読み込みに失敗しました」と出たときは、**連絡が来たらすぐに** Vercel の Project → Logs で同じ時刻のあたりを見る
  （無料プランの Logs は短いあいだしか残らない）。学習者の画面に「この番号をメンターに伝えてください」と番号が出ていれば、
  その番号で Logs を検索すると同じエラーが見つかる。
- **main への反映**: main は本番ブランチ。Yuki の確認が取れてからだけマージする。
- **長い休みのあと（Supabase の一時停止）**: Supabase の無料プランは、しばらく（目安7日ほど）使われないとプロジェクトが一時停止する。ふだんは毎日の自動アクセス（第4項の `CRON_SECRET`。第1部の「まだやっていないこと（2026-12-10 追加）」を終えてから有効）で止まらないはずだが、それでも止まったときの手順。年末年始などの休みのあとに codeship を開くとログイン画面に戻され、「いまサーバーにつながりません」と出て動かないとき（画面によっては「読み込みに失敗しました」）は、https://supabase.com/dashboard で codeship のプロジェクトを開き、「Paused」と出ていれば「Restore project」（再開）を押す。数分で元に戻り、データは消えない。休みの前に学習者へ「開けなかったら連絡してね」と伝えておくと安心。
