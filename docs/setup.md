# codeship 本番準備の手順

この手順は、Yuki のパソコンの Claude（Claude in Chrome）にそのまま渡して実行してもらう想定で書いています。

**守ること**
- APIキー・パスワードは、チャットやファイル、GitHub に書かない。ブラウザ上で Vercel の環境変数に直接入れる。
- 迷ったら止めて Yuki に聞く。課金プランへの切り替えはしない（すべて無料プラン）。

---

## 第1部（今すぐできる）　完了（2026-12-03）

Vercel の URL は `https://codeship-ten.vercel.app`。環境変数4つは Production と Preview に設定済み、Supabase の Site URL と Redirect URLs も設定済みです。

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
3. 「Environment Variables」に次の4つを入れる（第3項の値をそのままコピーして貼る）。

| Name | Value |
|------|-------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase の Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase の Publishable key |
| `SUPABASE_SECRET_KEY` | Supabase の Secret key |
| `NEXT_PUBLIC_SITE_URL` | いったん `https://codeship.vercel.app` のように仮の値（第5項で正しい値に直す） |

4. 「Deploy」を押す。今の main ブランチにはまだアプリが無いので、表示が空でも問題ない。
5. デプロイ後に表示される URL（例 `https://codeship-xxxx.vercel.app`）を控える。

### 5. URL をそろえる

1. Vercel の Project → Settings → Environment Variables で `NEXT_PUBLIC_SITE_URL` を第4項で控えた URL に直す（末尾の `/` は付けない）。
2. Supabase の「Authentication」→「URL Configuration」で:
   - Site URL: 同じ URL
   - Redirect URLs に `<その URL>/**` を追加
3. Vercel の Project → Settings → Git で「Production Branch」が `main` になっていることを確認する（アプリは開発用ブランチで作成中。main への反映は Yuki の確認後）。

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

### 10. 学習者を招待する

1. codeship にメンターでログインし、`/mentor/invite` で メール・表示名・目的（就活）・開始日（2026-12-11）を入れる。
2. 出てきた URL を LINE で送る。
   - リンクの有効期限は24時間（第2項の4で `86400` 秒に設定した場合。設定していなければ1時間）。リンクは1回だけ使える。期限が切れたら、同じメールでもう一度招待すると新しいリンクが出る（承諾前なら、再招待で新しいリンクに置き換わる）。
   - リンクを開くと「招待を受ける」ボタンのページが出る。ボタンを押すまで招待は使われないので、LINE のリンクプレビューで消費されることはない。
   - メンターがログインしたままリンクを開くと、「いま ○○ でログイン中です」と出てボタンは押せない（試しに押してアカウントが入れ替わらないように）。テストするときは、ログアウトするか別のブラウザ（シークレットウィンドウ）で開く。

### 11. 学習者がログインできなくなったとき（パスワードを忘れた・パスワードを決める前に画面を閉じた）

**学習者のユーザーを削除して招待し直さないこと。** 削除すると、その学習者の下書き・提出・つまずきの記録がすべて一緒に消える。

1. codeship にメンターでログインし、`/mentor/invite` で学習者の**登録済みのメールアドレス**を入れる（表示名などは何でもよい。登録済みの学習者のプロフィールは変わらない）。
2. 「招待リンクを作成」を押すと、登録済みのメールなので**「パスワード再設定リンク」**ができる（画面の見出しが「パスワード再設定リンクができました」になっていることを確かめる）。
3. そのリンクを LINE で学習者に送る。学習者がリンクを開いて「パスワードを再設定する」を押すと、新しいパスワードを決める画面に進む。記録はそのまま残る。
   - 有効期限・1回だけ使えること・リンクプレビューで消費されないことは、招待リンクと同じ。

---

## 補足

- **Secret key の更新（都合のよいときに）**: 画面に一度表示されたので、入れ替えておくと安心。Supabase で新しい Secret key を発行 → Vercel の `SUPABASE_SECRET_KEY` を置き換え → 再デプロイ（第8項）→ 古いキーを削除、の順。
- **main への反映**: main は本番ブランチ。Yuki の確認が取れてからだけマージする。
- **長い休みのあと（Supabase の一時停止）**: Supabase の無料プランは、しばらく（目安7日ほど）使われないとプロジェクトが一時停止する。年末年始などの休みのあとに codeship が「読み込みに失敗しました」などと出て動かないときは、https://supabase.com/dashboard で codeship のプロジェクトを開き、「Paused」と出ていれば「Restore project」（再開）を押す。数分で元に戻り、データは消えない。休みの前に学習者へ「開けなかったら連絡してね」と伝えておくと安心。
