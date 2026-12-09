# シフト管理アプリ: 学習者の Supabase を作る手順

学習者と Yuki が**いっしょに**読みながら進める手順書です。codeship の画面には出しません。

- 使うもの: 学習者の Supabase（無料プラン）。codeship の Supabase には入れません。
- 費用: ¥0。カードの登録は要りません。有料プランへの切りかえ（Upgrade）は押しません。
- かかる時間: 1 時間くらい。
- ひな形: codeship で「シフト管理のひな形から始める」を選ぶと入るファイル。部品（`lib/` と `config.js`）と、ほぼ空の画面（`index.html`・`style.css`・`app.js`）です。画面は、学習者がエディタの横の「作り方の道すじ」（`content/project-templates/shift/guide.yaml`）に沿って作ります。
- いつやるか: 道すじのステップ5（お試しモードで、シフトの一覧が出る）まで終わってから、ステップ6（Supabase でログインする）の前にやります。
- 始まりの合図: 学習者が、メンター（Yuki）に「ステップ6に入ります」と伝えます。そこから、この手順書を始めます。
- メンター用の答え: `templates/shift-app-answer/`（動く完成版。学習者には見せません）。学習者の画面がまだ途中で、Supabase の準備だけ先に確かめたいときは、Yuki がこれで確かめます。
- 流す SQL: リポジトリの `templates/shift-privacy/schema.sql`。
- くわしい仕組みと限界: `templates/shift-privacy/README.md`（Yuki は先に読んでおく）。

文中の `<…>` は、その場で本物の値に置きかえるところです。本物のメールアドレスやキーを、この手順書・チャット・コードのコメントに書き写さないでください。

---

## 0. はじめる前に決めること

- [ ] **職場（会社）の許可を取った。** 同僚の名前は個人情報です。許可が取れるまでは、本物の名前を入れません（テストは「テスト 一郎」のような仮の名前で行います）。
- [ ] だれが**店長役（manager）**になるかを決めた。最初に合言葉を決める人です。合言葉を変えられるのも manager だけです。
- [ ] 学習者のステップ6の前に、メンター用の答え（`templates/shift-app-answer/`）で、ダッシュボードに出ているキーの種類（anon public か、新しい画面の Publishable key か）でログインできることを、1 回確かめた（アプリは supabase-js 2.49.4 を読みこみます）。
- [ ] ログイン用のメールアドレスの決め方を決めた。**名前の入っていないもの**にします（下の「なぜ名前を入れないか」）。
- [ ] 職場の合言葉の案を、店長と決めた。12 文字以上で、関係のない言葉を 4 つ以上つなげたもの。誕生日や店の名前は使いません。合言葉はメールやチャットに書かず、手渡しで伝えます。

### なぜメールに名前を入れないか

名前は、ブラウザの中で暗号化してから保存します。でも、ログイン用のメールアドレスは、Supabase がそのまま（暗号化せずに）持ちます。メールが `yamada.hanako…` のような形だと、DB が漏れたときに、そこから名前がわかってしまいます。

- よい例: `<店の略>-staff01@<受け取れるドメイン>` のような、番号だけのもの
- さけたい例: 名前・あだ名・誕生日が入ったもの

この手順では、職場の人に招待メールを送らずに、ダッシュボードでアカウントを作ります（手順 6）。そのため、メールを受け取れなくてもログインはできます。ただし、パスワードを忘れたときの再設定メールは届かないので、そのときは Yuki か学習者がダッシュボードでパスワードを入れなおします。

---

## 1. Supabase のプロジェクトを作る（学習者のアカウントで）

1. 学習者が、自分の Supabase のアカウントを作ります（無料。GitHub でのログインか、`<学習者のメール>` で登録）。
2. 「New project」を押します。
   - Name: `shift-app` など、店の名前が入らないもの
   - Database Password: 「Generate a password」で作り、学習者のパスワード管理（スマホのパスワード保存など）に入れます。コードやチャットには書きません。この手順では使いません。
   - Region: `Northeast Asia (Tokyo)`
   - Plan: Free
3. 作り終わるまで 1〜2 分待ちます。

無料プランについて:
- 1 週間ほど使われないと、プロジェクトが**一時停止**します。止まるとアプリが動かなくなります。ダッシュボードの「Restore」で戻せます（データは残ります）。店で毎日使うなら、まず止まりません。
- 無料のプロジェクトは 2 つまでです。

## 2. アカウントの作り方と、だれでも登録できる状態を止める

ログインは、店の人だけにします。アカウントは、**メンターがダッシュボードで作ります**（手順 6・7）。作るときに「**Auto Confirm User**」にチェックを入れるので、確認メールは使いません。そのため、メールの確認に関する設定（Confirm email など）は、どちらでも動きます。

1. 左のメニューの **Authentication** → **Sign In / Providers**（画面によっては **Settings**）を開きます。
2. **Allow new users to sign up** をオフにして、保存します。

（ダッシュボードのメニューや項目の名前は、変わることがあります。見つからないときは、近い名前を探します。）

なぜオフにするか: ログインできる人なら、だれでも `create_workspace` を呼んで、自分の職場を作れます。1 人あたりの上限はありません。登録を開けたままだと、URL とキーを見た人がアカウントを作り、職場を作りつづけて DB を勝手に使えてしまいます（ほかの職場は読めませんが、容量が使われます）。

## 3. SQL を流す

1. `templates/shift-privacy/schema.sql` を開いて、**Yuki が中身を読みます**（学習者もいっしょに、表の名前とコメントだけ追えば十分です）。
2. Supabase の左のメニューの **SQL Editor** を開き、「New query」を押します。
3. `schema.sql` を全部はりつけて、「Run」を押します。
4. 「Success. No rows returned」と出れば成功です。エラーが出たら、そのまま Yuki が読みます（2 回流すと「already exists」と出ます。そのときは 1 回目で入っています）。

できるもの: 表が 4 つ（`workspaces`・`workspace_members`・`staff`・`shifts`）と、それぞれの RLS（自分の職場の行しか読めない決まり）、職場を作る関数 `create_workspace`、合言葉を変える関数 `rotate_workspace`。

## 4. RLS が効いているか確かめる

1. **Table Editor** を開き、4 つの表それぞれに「RLS enabled」と出ていることを確かめます。「RLS disabled」が 1 つでもあれば、先へ進みません。
2. くわしい確かめ方（2 人のテスト用ユーザーで、相手の職場が見えないこと など）は `templates/shift-privacy/README.md` の「Supabase で使う手順」の 2 にあります。Yuki が、手順 7 のあとにテスト用のアカウントで行います。

## 5. config.js に URL とキーを書く

メンターが 2 つの値を学習者に伝え、**学習者が自分で** `config.js` に打ちこみます（道すじのステップ6と同じ形です）。

1. 左のメニューの **Project Settings** → **API**（画面によっては **Data API** と **API Keys**。名前は変わることがあります）を開きます。
2. 次の 2 つを写します。
   - **Project URL**（`https://<プロジェクトのID>.supabase.co` の形）
   - anon public のキー（新しい画面では Publishable key。`sb_publishable_` から始まります）
3. 学習者が、codeship のプロジェクトの `config.js` を開き、`""` の中に書きます。

```js
export const SUPABASE_URL = "https://<プロジェクトのID>.supabase.co";
export const SUPABASE_ANON_KEY = "<anon public のキー>";
```

ここで書いてよいのは、この 2 つだけです。

- URL と anon public のキーは、公開してよい値です。チャットで送ってかまいません。アプリを公開すると、だれでも見られます。守りは RLS が受け持ちます（だから手順 4 が大切です）。
- **service_role / Secret key（`sb_secret_` から始まる）は、ぜったいに書きません。** RLS を通りぬける鍵です。
- 次の 3 つは、コード・チャット・スクリーンショットのどこにも出しません: service_role / Secret key、手順 1 の Database Password、API の設定画面のスクリーンショット（キーが写るため）。

書いたら、学習者が道すじのステップ6（ログインの画面）を作ります。手順 6 からは、そのログインの画面を使います（まだできていなければ、Yuki がメンター用の答えで確かめます）。

以下の「」の中の画面の文は、メンター用の答えのものです。学習者の画面では、文がちがってもかまいません。

## 6. 店長のアカウントを作り、職場をつくる

1. **Authentication** → **Users** → 「Add user」→「**Create new user**」を押します。
   - Email: `<店長のログイン用メール>`（名前の入っていないもの）
   - Password: 店長と決めたもの。店長に手渡しで伝えます。
   - 「**Auto Confirm User**」にチェックを入れます（確認メールを送らずに使えるようにします）。
2. 店長が（その場で、店長の端末で）アプリを開き、そのメールとパスワードでログインします。
3. 「職場の合言葉を決めます」の画面が出るので、店長が合言葉を 2 回入れて「合言葉を決める」を押します。ここで職場ができ、店長が manager になります。
4. **Table Editor** → `workspaces` に 1 行できたことを確かめます。この 1 行ができるまで、手順 7 には進みません。

合言葉の決め方の画面は、職場ごとに 1 回だけ出ます。2 回目からは「合言葉を入れてください」の画面になります。

## 7. 職場の人を足す

**店長が、ログインして合言葉を決めたあと（手順 6 が終わって、`workspaces` に 1 行できたあと）にだけ**行います。先に足してはいけません。

もし足す前に、職場の人がログインしてしまうと、その人には「合言葉を決める」の画面が出ます。そこで合言葉を決めると、その人だけの 2 つ目の職場ができてしまいます。

そうなったときの直し方:
1. 下の SQL で、その人を正しい職場（店長の職場）に足します。
2. その人に、ログインしなおしてもらいます（アプリは、いちばん古い職場を開くので、店長の職場が開きます）。
3. まちがってできた職場は、SQL Editor で消してかまいません: `delete from public.workspaces where id = '<まちがって作った職場の id>';`（`workspaces` の行の `id` は、Table Editor で見ます）。

1 人ずつ、次を行います。

1. **Authentication** → **Users** → 「Add user」→「Create new user」で、アカウントを作ります（メールは名前の入っていないもの、「Auto Confirm User」にチェック）。
2. **SQL Editor** で、次を流します（`<…>` を置きかえます）。SQL Editor は管理者の権限で動くので、RLS を通らずに入れられます。メールだけで足せます。

```sql
insert into public.workspace_members (workspace_id, user_id, role)
select w.id, u.id, 'member'
from public.workspaces w, auth.users u
where u.email = '<その人のログイン用メール>'
  and w.id = (select id from public.workspaces order by created_at limit 1);

select * from public.workspace_members;  -- 2 行になっていれば OK
```

職場の人が 2 人目以降のときは、行が増えます（店長 1 行 + 職場の人の数）。`insert` が 0 行のときは、メールの書きまちがいです。
3. その人に、ログイン用のメールとパスワード、職場の合言葉を**手渡し**で伝えます（紙に書いて渡したら、覚えたあとで捨ててもらいます）。

## 8. 動くか確かめる

テスト用の仮の名前で行います。

- [ ] 店長のアカウントで入り、スタッフ「テスト 一郎」を足して、シフトを 1 つ足すと、一覧に出る。
- [ ] **Table Editor** → `staff` の `name_enc` が `v1.` で始まる読めない文字で、「テスト 一郎」がどこにも出ていない。
- [ ] 職場の人のアカウントで入り、同じ合言葉で、同じ一覧が見える。
- [ ] 違う合言葉では「合言葉が違います」と出る。
- [ ] ログアウトしてから読みこみ直すと、ログインの画面に戻る。
- [ ] スマホ（幅の狭い画面）で、横にスクロールしない。

ここまでできたら、本物の名前を入れてよいかを、もう一度職場の許可と照らして確かめます。

## 9. 困ったとき

ダッシュボードのメニュー名は変わることがあります。

| 起きること | 見るところ |
| --- | --- |
| 「メールアドレスかパスワードが違います」 | Users にその人がいるか。「Auto Confirm User」にチェックを入れたか（入れ忘れたら、Users の一覧でその人を選んで確認済みにする） |
| 合言葉は合っているのに「合言葉が違います」 | 全角・半角や、大文字・小文字のちがい。店長が合言葉を変えたあとなら、新しい合言葉を使う |
| 店長でない人に「合言葉を決める」が出る | その人が `workspace_members` に入っていない（手順 7 をまだしていない）。入っていないと、職場の行が 0 件に見えます。ここで合言葉を決めさせない（手順 7 の「そうなったときの直し方」） |
| 「ログインできませんでした: …」 | プロジェクトが一時停止していないか、ネットにつながっているか |
| 「職場の作成に失敗しました」 | 手順 3 の SQL を流したか |
| 何も読みこまれない・画面が止まる | プロジェクトが一時停止していないか（ダッシュボードで Restore） |
| お試しモードのまま、Supabase に保存されない | `config.js` の 2 つが空のまま。または、保存先がまだ `createLocalBackend` のまま（道すじのステップ6） |

### 9-a. 合言葉を、全員が忘れた

名前は暗号化されているので、**合言葉がないと戻せません**（Yuki にも戻せません）。やり直すしかありません。SQL Editor で、次を流します。

```sql
delete from public.workspaces;
```

消えるもの: `workspaces`（職場）と、そこにつながる `workspace_members`（職場の人の紐づけ）・`staff`（暗号化した名前）・`shifts`（シフト）。`schema.sql` の `on delete cascade` で、まとめて消えます。消えないもの: Users のアカウント（`auth.users`）。ログイン用のメールとパスワードは、そのまま使えます。

そのあと、手順 6（店長が新しい合言葉を決める）と手順 7（職場の人を足す）を、もう一度行います。スタッフとシフトは、入れなおしです。

### 9-b. 表と関数を、まるごと作りなおす

`schema.sql` を直したときなどに使います。**データは全部消えます。** 先に 9-c のバックアップを取ります。SQL Editor で、次を流します（表を先に消すと、RLS のポリシーとトリガーもいっしょに消えます）。

```sql
drop table if exists public.shifts cascade;
drop table if exists public.staff cascade;
drop table if exists public.workspace_members cascade;
drop table if exists public.workspaces cascade;

drop function if exists public.create_workspace(text, int, text);
drop function if exists public.rotate_workspace(uuid, text, int, text, int, jsonb);
drop function if exists public.check_staff_key_version();
drop function if exists public.keep_a_manager();
drop function if exists public.is_member(uuid);
drop function if exists public.is_manager(uuid);
```

（トリガー `staff_key_version` と `members_keep_a_manager` は、表といっしょに消えます。）そのあと、手順 3 のとおり `schema.sql` をもう一度流し、手順 4 で RLS を確かめ、手順 6・7 をやりなおします。

### 9-c. 無料プランの止まり方と、バックアップ

- 1 週間ほど使われないと、プロジェクトが一時停止します。ダッシュボードの「Restore」で戻せます。
- 無料プランには、自動のバックアップがありません。
- 簡単なバックアップ: **Table Editor** で、表（`workspaces`・`workspace_members`・`staff`・`shifts`）を 1 つずつ開き、CSV で書き出して（Export）、学習者の管理する場所に置きます。名前は暗号文のままなので、合言葉がないと読めません。ファイルをチャットで送ったり、公開の場所に置いたりしません。

### 9-d. RLS の簡単な自己チェック

職場に入っていない人には、行が 0 件に見えることを確かめます。**手早い確認だけです**（くわしい確かめは `templates/shift-privacy/README.md` の「Supabase で使う手順」の 2）。SQL Editor で、次を流します。`<職場に入っていない人の UID>` は、Users にある、まだ職場に足していないアカウントの UID です。

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"<職場に入っていない人の UID>"}';
select count(*) from public.workspaces;  -- 0
select count(*) from public.staff;       -- 0
rollback;
```

0 以外が出たら、先へ進まずに、手順 4 をやりなおします。

## 10. このあと学習者が作るところ

道すじの7つのステップが終わったら、次は学習者が考えて作ります（暗号化の部分 `lib/` は書きかえません）。

- 見た目の工夫、シフトの希望の提出などの機能
- 合言葉を変える画面（人が辞めたとき）。`lib/store.js` の `changePassphrase` を使います。手順は `templates/shift-privacy/README.md` の「合言葉の配り方と変え方」にあります。
- パスワードを変える画面（いまは手順 6・7 で決めたパスワードのまま使います）

人が辞めたときは、Yuki か店長が次を行います: `workspace_members` からその人の行を消す → Users からアカウントを消す → 合言葉を変える → 新しい合言葉を残る人に手渡しで配る。
