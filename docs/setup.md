# codeship 本番準備の手順

この手順は、Yuki のパソコンの Claude（Claude in Chrome）にそのまま渡して実行してもらう想定で書いています。

**守ること**
- APIキー・パスワードは、チャットやファイル、GitHub に書かない。ブラウザ上で Vercel の環境変数に直接入れる。
- 迷ったら止めて Yuki に聞く。課金プランへの切り替えはしない（すべて無料プラン）。

---

## 第1部（今すぐできる）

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

6. Supabase の「SQL Editor」→「New query」で、リポジトリの `supabase/migrations/20261203000000_r1_core.sql` の中身を全部貼って「Run」する。
   - **1回だけ実行する**（2回目はエラーになる。エラーが出たら止めて Yuki／開発側に連絡）。
   - 成功すると「Table Editor」に `profiles` `drafts` `submissions` `stumbles` の4つが出る。
7. メンター（Yuki）のアカウント作成: 「Authentication」→「Users」→「Add user」→「Create new user」でメールとパスワードを入れ、「Auto Confirm User」を ON にして作る。その後 SQL Editor で次を実行する。
   ```sql
   update profiles set role = 'mentor', display_name = 'Yuki'
   where id = (select id from auth.users where email = '<Yukiのメール>');
   ```
8. 学習者の招待: codeship にメンターでログインし、`/mentor/invite` でメール・表示名・目的（就活）・開始日を入れる。出てきた URL を LINE で送る（有効期限は24時間）。
