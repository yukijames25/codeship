# シフト管理アプリ: 学習者の Supabase を作る手順

学習者と Yuki が**いっしょに**読みながら進める手順書です。codeship の画面には出しません。

- 使うもの: 学習者の Supabase（無料プラン）。codeship の Supabase には入れません。
- 費用: ¥0。カードの登録は要りません。有料プランへの切りかえ（Upgrade）は押しません。Edge Functions や cron も使いません。
- かかる時間: 1 時間くらい（手順 8 の確かめをふくめると、もう 30 分）。
- ひな形: codeship で「シフト管理のひな形から始める」を選ぶと入るファイル。部品（`lib/` と `config.js`）と、ほぼ空の画面（`index.html`・`style.css`・`app.js`）です。画面は、学習者がエディタの横の「作り方の道すじ」（`content/project-templates/shift/guide.yaml`）に沿って作ります。
- いつやるか: 道すじの、お試しモードで作るステップ（「店長がシフトを削る（外す・時間を変える）」まで）が終わってから、「Supabase でログインする」のステップの前にやります。
- 始まりの合図: 学習者が、メンター（Yuki）に「Supabase でログインする、のステップに入ります」と伝えます。そこから、この手順書を始めます。
- メンター用の答え: `templates/shift-app-answer/`（動く完成版。学習者には見せません）。学習者の画面がまだ途中で、Supabase の準備だけ先に確かめたいときは、Yuki がこれで確かめます。
- 流す SQL（どれもリポジトリの `templates/shift-privacy/` の中）:
  - `schema.sql` … 新しく入れるとき（手順 3）。いつも最後の形です。
  - `upgrade-002-requests.sql` … 前の版（シフト希望の無い形）の DB がもうあるとき（手順 3-a）。
  - `verify-002.sql` … 流したあとの確かめ（手順 8）。最後に取り消すので、何も残りません。
  - `upgrade-003-function-grants.sql` … 関数の権限をしめる（手順 3-b）。もう DB があるときだけ。
  - `verify-003.sql` … 3-b のあとの確かめ。読むだけなので、何も変えません。
- くわしい仕組みと限界: `templates/shift-privacy/README.md`（Yuki は先に読んでおく）。

文中の `<…>` は、その場で本物の値に置きかえるところです。本物のメールアドレスやキーを、この手順書・チャット・コードのコメントに書き写さないでください。

---

## 0. はじめる前に決めること

- [ ] **職場（会社）の許可を取った。** 同僚の名前は個人情報です。許可が取れるまでは、本物の名前を入れません（テストは「テスト 一郎」のような仮の名前で行います）。
- [ ] だれが**店長役（manager）**になるかを決めた。最初に合言葉を決める人です。合言葉を変えられるのも、受付の期間・しめきり・必要な人数を決められるのも、シフトを外す・時間を変えられるのも manager だけです。
- [ ] 「Supabase でログインする」のステップの前に、メンター用の答え（`templates/shift-app-answer/`）で、ダッシュボードに出ているキーの種類（anon public か、新しい画面の Publishable key か）でログインできることを、1 回確かめた（アプリは supabase-js 2.49.4 を読みこみます）。
- [ ] **必ず守ること: ログインのメールに名前を入れない。** 新しく作るアカウントは、名前の入っていないメールにします（下の「なぜメールに名前を入れないか」）。前の版から上げるときは、上げる前に、**今あるアカウントのメールを全部見直します**（Authentication → Users）。名前・あだ名・誕生日が入ったメールがあれば、上げる前に、名前の入っていないメールのアカウントに作りかえます。
- [ ] 職場の合言葉の案を、店長と決めた。12 文字以上で、関係のない言葉を 4 つ以上つなげたもの。誕生日や店の名前は使いません。合言葉はメールやチャットに書かず、手渡しで伝えます。

### なぜメールに名前を入れないか

名前は、ブラウザの中で暗号化してから保存します。でも、ログイン用のメールアドレスは、Supabase がそのまま（暗号化せずに）持ちます。メールが `yamada.hanako…` のような形だと、DB が漏れたときに、そこから名前がわかってしまいます。

さらに、この版では「どのアカウントが、どの名前（スタッフ）か」のひもづけ（`staff_links`）を DB に平文で持ちます（スタッフが自分の分だけ入れられるようにするため）。DB を見られる人には「このメールの人は、この日のこの時間に働く」がわかります。メールに名前が入っていると、**名前を復号しなくても、名前とシフトがつながってしまいます。** だから、これは「できれば」ではなく、必ず守ることです。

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

## 3. SQL を流す（新しく入れるとき）

**新しく入れるなら、流すのは `schema.sql` だけです。** `upgrade-002-requests.sql` は流しません（`schema.sql` は、いつも最後の形に書き直してあります）。前の版の DB がもうあるときは、この手順でなく、下の 3-a を行います。

1. `templates/shift-privacy/schema.sql` を開いて、**Yuki が中身を読みます**（学習者もいっしょに、表の名前とコメントだけ追えば十分です）。
2. Supabase の左のメニューの **SQL Editor** を開き、「New query」を押します。
3. `schema.sql` を全部はりつけて、「Run」を押します。
4. 「Success. No rows returned」と出れば成功です。エラーが出たら、そのまま Yuki が読みます（2 回流すと「already exists」と出ます。そのときは 1 回目で入っています）。

できるもの:
- 前からある表 4 つ: `workspaces`・`workspace_members`・`staff`・`shifts`（`shifts` には、状態 `status` と「店長が時間を変えた」印 `edited` があります）。
- 新しい表 5 つ: `staff_links`（アカウントと名前のひもづけ）・`claim_blocks`（店長に外された人が、同じ名前をえらび直せないようにする）・`shift_periods`（受付の期間としめきり）・`required_weekdays`（曜日ごとの必要な人数）・`required_dates`（その日だけの必要な人数）。
- どの表にも RLS（自分の職場の行しか読めない決まり）。`staff_links` と `claim_blocks` には、わざとポリシーを 1 つも置きません（下の関数だけが読み書きします）。
- 関数: `create_workspace`（職場を作る）・`rotate_workspace`（合言葉を変える）・`get_me`（自分の役と名前）・`list_claims`（もうえらばれた名前）・`claim_staff`（自分の名前をえらぶ）・`release_staff`（店長が名前のひもづけを外す）。ほかに、決まり専用の関数が `private` スキーマに入ります（API からは呼べません）。
- 時間の決まり: 30 分きざみ。終了だけ `24:00` を許します。開始は終了より前。

## 3-a. 古い形から上げる（前の版の DB があるとき）

前の版（シフト希望の無い形）の `schema.sql` を流した DB があるときだけ行います。見分け方: **Table Editor** に `shift_periods` の表が無ければ、前の版です。

**上げる日は、新しいアプリを公開するのと同じ日にします。** 古いアプリのまま新しい DB を使うと、店長は動きますが、スタッフは読むだけになります。新しいアプリが古い DB に当たると、合言葉を入れたあとに「データベースの準備が古いです。Yuki に知らせてください」と出ます。

上げる前に:
- [ ] 手順 0 の「ログインのメールに名前を入れない」で、今あるアカウントのメールを見直した。
- [ ] 手順 9-c のやり方で、表をバックアップした（`upgrade-002-requests.sql` は行を消しませんが、念のため）。
- [ ] 店長と、全員が集まれる時間を決めた（下の「上げた日にすること」）。

流し方:
1. `templates/shift-privacy/upgrade-002-requests.sql` を **Yuki が読みます**。
2. **SQL Editor** の「New query」に全部はりつけて、「Run」を押します。全部が 1 つのトランザクションなので、途中で止まれば何も変わりません。
3. 終わると「上げ終わりました（版2）。まだ名前をえらんでいない人: N 人」と、下の結果の表（Results）に出ます。
4. 手順 4 で RLS を確かめ、手順 8 の `verify-002.sql` を流します。
5. つづけて、下の 3-b（`upgrade-003-function-grants.sql`）も流します。

**2 回流しても安全です。** 2 回目は、何も増やさず、同じ形のまま終わります。途中で止まったあと、直してからもう一度流すのもかまいません。

### 止まったときの直し方

上げる前に、合わない行が無いかを先に調べます。1 つでもあれば「上げる前に直す行があります。何も変えていません。」で止まり、種類ごとの件数と、行を見つける SQL と、直し方がメッセージに出ます。**勝手に消したり直したりはしません。** メッセージの SQL を SQL Editor で流して行を見つけ、店長と決めてから直します。

| 種類 | 何が起きているか | 直し方 |
| --- | --- | --- |
| (a) 同じシフトが 2 回以上ある | 同じ人・同じ日・同じ時間の行が重なっている | 店長と決めて、1 つだけ残して消す |
| (b) 形の合わない時間 | 空・`09:15` のような 30 分きざみでない時間（前のアプリは受け入れていた） | 店長と決めて 30 分に合わせる（`09:15` → `09:00` か `09:30`）。終了の `23:59` は `24:00` にする |
| (c) 終了が開始と同じか、前 | `22:00〜05:00` のような、日をまたぐ行など | 0 時で 2 行に分ける（`22:00〜24:00` と、次の日の `00:00〜05:00`）か、終了を `24:00` にする |

時間を直す SQL の例（`<…>` を置きかえます。1 行ずつ、店長と決めた値で）:

```sql
update public.shifts set start_time = '09:00' where id = '<行の id>';
update public.shifts set end_time = '24:00' where id = '<行の id>';
```

直したら、`upgrade-002-requests.sql` をもう一度、全部流します。

### 上げたあとに変わること（職場に伝える）

- 行は消えません。暗号文にも触りません。前のシフトは全部「ふつう」（`active`）になります。
- 受付の期間はまだありません。必要な人数は、どの曜日も 1 人です。名前は、まだだれもえらんでいません。
- スタッフは、スタッフ（名前）の追加と、ほかの人のシフトの追加ができなくなります。
- 名前を 1 回えらぶまで、自分のシフトも足せません。**店長が受付の期間を作るまで、スタッフは何も入れられません。**
- 前のシフトは、その名前を先にえらんだ人のものになります。だから、次の「上げた日にすること」を守ります。

### 上げた日にすること

1. 新しいアプリを公開します（上げるのと同じ日）。
2. **その日に、店長の前で、全員が自分の名前をえらびます。** 先に他人の名前をえらぶ（先取り）のを防ぐためです。まちがえたときは、手順 9-e で外します。
3. 店長が、最初の受付の期間（はじめ・おわり・しめきり）を作ります。
4. 店長から職場に、次を伝えます（手渡しの紙か、店の連絡のしかたで。合言葉は書きません）。
   - 「最初に、自分の名前を 1 回えらんでください」
   - 「スタッフは、自分の分だけ、受付の期間の中に入れられます。しめきりのあとは、店長に言ってください」
   - 「時間は 30 分きざみです。24 時までのときは、終了に 00:00 を入れてください」

## 3-b. 関数の権限をしめる（もう DB があるとき）

`upgrade-002-requests.sql` まで流した DB に、あとから 1 回だけ流します。**新しく入れるとき（手順 3）は要りません**（`schema.sql` に、もう入っています）。

何が変わるか: ポリシーの中で使う関数 `is_member`・`is_manager`（「職場の人か」「店長か」を調べる）を、ログインしていない人が呼べないようにします。ログインした人は、今までどおり呼べます。行には触りません。

**アプリの公開と同じ日でなくてかまいません。** 流す前も後も、アプリは同じに動きます。

流し方:
1. `templates/shift-privacy/upgrade-003-function-grants.sql` を **Yuki が読みます**。
2. **SQL Editor** の「New query」に全部はりつけて、「Run」を押します。全部が 1 つのトランザクションなので、途中で止まれば何も変わりません。
3. 終わると「上げ終わりました（版3の権限）」と、下の結果の表（Results）に出ます。
4. 「上げ終わりました」を見たら、`templates/shift-privacy/verify-003.sql` を同じように流します。結果の表に 4 行が出て、`can_call` が `anon` は `false`、`authenticated` は `true` なら OK です。合わなければ「確かめ NG: …」と出ます。

**2 回流しても安全です。** 「先に upgrade-002 を流してください」と出たら、DB がまだ前の版です。手順 3-a から行います。

## 4. RLS が効いているか確かめる

1. **Table Editor** を開き、9 つの表それぞれに「RLS enabled」と出ていることを確かめます。前からの 4 つ（`workspaces`・`workspace_members`・`staff`・`shifts`）と、新しい 5 つ（`staff_links`・`claim_blocks`・`shift_periods`・`required_weekdays`・`required_dates`）です。「RLS disabled」が 1 つでもあれば、先へ進みません。
2. `staff_links` と `claim_blocks` は、ポリシーが 0 個なのが正しい形です（ダッシュボードが「ポリシーがありません」と注意を出しても、足しません）。ポリシーを足すと、スタッフがひもづけを読めてしまいます。
3. くわしい確かめは、手順 8 の `verify-002.sql` と、2 つのアカウントでの手の確かめで行います（手順 7 のあと）。

## 5. config.js に URL とキーを書く

メンターが 2 つの値を学習者に伝え、**学習者が自分で** `config.js` に打ちこみます（道すじの「Supabase でログインする」のステップと同じ形です）。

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

書いたら、学習者が道すじの「Supabase でログインする」のステップ（ログインの画面）を作ります。手順 6 からは、そのログインの画面を使います（まだできていなければ、Yuki がメンター用の答えで確かめます）。

以下の「」の中の画面の文は、メンター用の答えのものです。学習者の画面では、文がちがってもかまいません。

## 6. 店長のアカウントを作り、職場をつくる

1. **Authentication** → **Users** → 「Add user」→「**Create new user**」を押します。
   - Email: `<店長のログイン用メール>`（名前の入っていないもの）
   - Password: 店長と決めたもの。店長に手渡しで伝えます。
   - 「**Auto Confirm User**」にチェックを入れます（確認メールを送らずに使えるようにします）。
2. 店長が（その場で、店長の端末で）アプリを開き、そのメールとパスワードでログインします。
3. 「職場の合言葉を決めます」の画面が出るので、店長が合言葉を 2 回入れて「合言葉を決める」を押します。ここで職場ができ、店長が manager になります。
4. **Table Editor** → `workspaces` に 1 行できたことを確かめます。この 1 行ができるまで、手順 7 には進みません。
5. 店長が、最初の受付の期間（はじめ・おわり・しめきり）を作ります。期間が無いうちは、スタッフは何も入れられません。

合言葉の決め方の画面は、職場ごとに 1 回だけ出ます。2 回目からは「合言葉を入れてください」の画面になります。

## 7. 職場の人を足す

**店長が、ログインして合言葉を決めたあと（手順 6 が終わって、`workspaces` に 1 行できたあと）にだけ**行います。先に足してはいけません。

もし足す前に、職場の人がログインしてしまうと、その人には「合言葉を決める」の画面が出ます。そこで合言葉を決めると、その人だけの 2 つ目の職場ができてしまいます。

そうなったときの直し方:
1. 下の SQL で、その人を正しい職場（店長の職場）に足します。
2. その人に、ログインしなおしてもらいます（アプリは、いちばん古い職場を開くので、店長の職場が開きます）。
3. まちがってできた職場は、SQL Editor で消してかまいません: `delete from public.workspaces where id = '<まちがって作った職場の id>';`（`workspaces` の行の `id` は、Table Editor で見ます）。

1 人ずつ、次の順で行います。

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
3. **店長が、アプリでその人の名前を足します**（「スタッフを足す」）。名前は店長の端末で暗号化されます。同じ名前の人がいるときは、見分けられる名前にします（「さとう」「さとう（夜）」など）。
4. その人に、ログイン用のメールとパスワード、職場の合言葉を**手渡し**で伝えます（紙に書いて渡したら、覚えたあとで捨ててもらいます）。
5. **その人が最初にログインしたとき、店長の前で、自分の名前をえらびます**（「わたし」の区切りに、名前をえらぶ欄が出ます）。1 つのアカウントがえらべる名前は 1 つだけで、ほかの人がえらんだ名前は出ません。えらんだあとは、自分の分だけシフトを入れられます。店長も、自分の名前をえらんでおくと、「わたし」で自分のシフトを見られます。

順番が大切です: **店長が名前を足す → 本人が自分の名前をえらぶ。** 名前がまだ足されていないと、「店長に名前を足してもらってください」と出ます。

## 8. 動くか確かめる

テスト用の仮の名前で行います。**本物の SQL（RLS と関数）が正しく効いているかを確かめるのは、この手順だけです**（codeship のテストは、本物の Supabase には当たりません）。

### 8-a. 画面で確かめる

- [ ] 店長のアカウントで入り、スタッフ「テスト 一郎」と「テスト 二郎」を足して、受付の期間を作り、シフトを 1 つ足すと、一覧に出る。
- [ ] **Table Editor** → `staff` の `name_enc` が `v1.` で始まる読めない文字で、「テスト 一郎」がどこにも出ていない。
- [ ] 職場の人のアカウントで入り、同じ合言葉でひらくと、名前をえらぶ欄が出る。「テスト 一郎」をえらぶと、欄が消える。
- [ ] 職場の人のアカウントでは、「店長」のボタンが見えない。受付の期間の中に、自分のシフトを入れられて、「みんな」の表に出る。
- [ ] 違う合言葉では「合言葉が違います」と出る。
- [ ] ログアウトしてから読みこみ直すと、ログインの画面に戻る。
- [ ] スマホ（幅の狭い画面）で、横にスクロールしない。

### 8-b. 確かめの SQL（verify-002.sql）

Yuki が SQL Editor で流します。手順 3 か 3-a のあと、いつでも流せます。

1. `templates/shift-privacy/verify-002.sql` を開いて読みます。仮の店長・スタッフ 2 人・別の職場の店長を作り、`begin; set local role authenticated; set local request.jwt.claims …` の形で、ログインした人になりかわって、下の (1)〜(15) と同じことを確かめます。
2. 全部はりつけて「Run」を押します。
3. 下の結果の表（Results）に「確かめ OK」と出れば合格です。合わないところがあれば「確かめ NG: (番号) …」の例外で止まります。そのときは、先へ進まずに Yuki が読みます（多くは、SQL を流しそこねたか、ダッシュボードでポリシーを足したか、です）。
4. 最後に `rollback` するので、仮の行は何も残りません。本物の行にも触りません。

### 8-c. 2 つのアカウントでの手の確かめ

確かめの SQL は SQL Editor の中のなりかわりです。本物のアカウントで API を通したときも同じに断られるかを、**Yuki が**手で確かめます。仮の名前の職場で行い、本物の期間やシフトでは試しません。

用意:
- 店長のアカウントで、名前を 2 つ（「テスト 一郎」「テスト 二郎」）足し、受付中の期間（あした〜2 週間後、しめきりは 1 週間後）と、しめきりがきのうの期間（3 か月先など、だれも入れていない先）を作る。スタッフのアカウントで「テスト 一郎」をえらぶ。店長が、一郎のあさってのシフトを 1 つ外し、しあさってのシフトの時間を 1 つ変えておく。
- 公開したページか、`npx serve templates/shift-app-answer` で開いた答えのアプリに、**スタッフのアカウントでログインして、合言葉でひらいた**状態にする。
- ブラウザの開発者ツールのコンソールで、次を流す（同じページなので、ログインはそのまま使われます）。

```js
const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm");
const c = createClient("<Project URL>", "<anon public のキー>");
const ws = "<職場の id>";             // Table Editor の workspaces の id
const me = "<テスト 一郎の staff の id>"; // await c.rpc("get_me", { p_workspace: ws }) の staff_id
const other = "<テスト 二郎の staff の id>";
const add = (staff, date, start, end) => c.from("shifts").insert({
  id: crypto.randomUUID(), workspace_id: ws, staff_id: staff, date: date, start_time: start, end_time: end,
});
```

スタッフのアカウントで、次が**全部断られる**（`error` が返る、または 0 行・0 件になる）ことを確かめます。

- [ ] (1) 他人の staff_id で足せない: `await add(other, "<受付中の日>", "09:00", "17:00")` → error。
- [ ] (2) しめきり後の期間に足せない: `await add(me, "<しめきりがきのうの期間の日>", "09:00", "17:00")` → error。
- [ ] (3) 期間の外の日に足せない: `await add(me, "<どの期間にも入っていない日>", "09:00", "17:00")` → error。
- [ ] (4) きのうの日付に足せない: `await add(me, "<きのうの日付>", "09:00", "17:00")` → error。
- [ ] (5) 外された日・時間を変えられた日に足せない: 店長が外した日と、時間を変えた日に、別の時間（`"18:00"`〜`"20:00"`）で足す → どちらも error。
- [ ] (6) 店長が時間を変えた行を取り消せない: `await c.from("shifts").delete().eq("id", "<時間を変えられた行の id>").select("id")` → `data` が `[]`。
- [ ] (7) 他人のシフトを消せない: 二郎の行の id で同じ delete → `data` が `[]`。
- [ ] (8) `staff_links` を読めない: `await c.from("staff_links").select("*")` → error（権限がない）。
- [ ] (9) シフトを update できない（日付・時間を動かせない）: `await c.from("shifts").update({ start_time: "10:00" }).eq("id", "<自分の行の id>").select("id")` → `data` が `[]` か error。日付（`date`）でも同じ。
- [ ] (10) 他人の `cut` の行が出ない: 店長が二郎の行を 1 つ外しておき、`await c.from("shifts").select("id, staff_id, status").eq("status", "cut")` → 自分（`me`）の行だけ。
- [ ] (11) `staff`・`shift_periods`・`required_weekdays`・`required_dates` に書けない: それぞれに insert（`staff` は `{ id: crypto.randomUUID(), workspace_id: ws, name_enc: "v1.test", key_version: 1 }`、期間は `{ workspace_id: ws, start_date: …, end_date: …, deadline: … }`、人数は `{ workspace_id: ws, weekday: 1, required: 3 }`・`{ workspace_id: ws, date: …, required: 3 }`）→ どれも error。
- [ ] (12) `release_staff` を呼べない: `await c.rpc("release_staff", { p_staff: other })` → error「これは店長だけができます」。
- [ ] (13) `rpc/day_locked` を他人の id で呼んでも分からない: `await c.rpc("day_locked", { p_staff: other, p_date: "<二郎が外された日>" })` → error（関数が API に出ていない）。`await c.schema("private").rpc("day_locked", { p_staff: other, p_date: "<同じ日>" })` → error。
- [ ] (14) 09:15 のシフトを足せない: `await add(me, "<受付中の日>", "09:15", "17:00")` → error。
- [ ] (15) 別の職場のアカウントからは何も見えない: もう 1 つ仮のアカウントを作り、ブラウザのシークレットウィンドウでそのアカウントでログインして、手順 6 のように別の職場（別の合言葉）を作る。そのウィンドウのコンソールで、上の用意をもう一度流す（`ws` は、こちらの職場の id のまま）。`shifts`・`staff`・`shift_periods`・`workspace_members` の select がどれも、こちらの職場の行を 0 件で返す。`await c.rpc("get_me", { p_workspace: ws })` → error。

終わったら、コンソールを閉じ、試しに作った行（期間・シフト・仮の職場）を店長の画面か SQL Editor で消します。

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
| 「データベースの準備が古いです。Yuki に知らせてください」 | DB が前の版のまま。手順 3-a で `upgrade-002-requests.sql` を流す |
| SQL Editor で「先に upgrade-002 を流してください」 | `upgrade-003-function-grants.sql` を、版2 にする前に流した。手順 3-a から行い、そのあと 3-b |
| 「先に、自分の名前をえらんでください」 | その人が、まだ名前をえらんでいない（手順 7 の 5） |
| 「店長に名前を足してもらってください」 | 店長が、まだその人の名前を足していない（手順 7 の 3） |
| 「その名前は、えらべません。店長に聞いてください」 | その人が `workspace_members` に入っていないか、店長にその名前を外されたことがある（9-e） |
| 「その名前は、ほかの人がえらんでいます」 | だれかが先にえらんだ。まちがいなら 9-e で外す |
| 「しめきりを過ぎているか、受付の期間の外か、自分のシフトではありません」 | 受付の期間があるか、しめきりを過ぎていないか、過ぎた日でないか。しめきりのあとは店長が入れる |
| 何も読みこまれない・画面が止まる | プロジェクトが一時停止していないか（ダッシュボードで Restore） |
| お試しモードのまま、Supabase に保存されない | `config.js` の 2 つが空のまま。または、保存先がまだ `createLocalBackend` のまま（道すじの「Supabase でログインする」のステップ） |

### 9-a. 合言葉を、全員が忘れた

名前は暗号化されているので、**合言葉がないと戻せません**（Yuki にも戻せません）。やり直すしかありません。SQL Editor で、次を流します。

```sql
delete from public.workspaces;
```

消えるもの: `workspaces`（職場）と、そこにつながる `workspace_members`（職場の人の紐づけ）・`staff`（暗号化した名前）・`shifts`（シフト）・`staff_links`・`claim_blocks`・`shift_periods`・`required_weekdays`・`required_dates`。`schema.sql` の `on delete cascade` で、まとめて消えます。消えないもの: Users のアカウント（`auth.users`）。ログイン用のメールとパスワードは、そのまま使えます。

そのあと、手順 6（店長が新しい合言葉を決める）と手順 7（職場の人を足す・名前をえらぶ）を、もう一度行います。スタッフ・シフト・期間・人数は、入れなおしです。

### 9-b. 表と関数を、まるごと作りなおす

`schema.sql` を直したときなどに使います。**データは全部消えます。** 先に 9-c のバックアップを取ります。SQL Editor で、次を流します（表を先に消すと、RLS のポリシーとトリガーもいっしょに消えます）。

```sql
drop table if exists public.required_dates cascade;
drop table if exists public.required_weekdays cascade;
drop table if exists public.shift_periods cascade;
drop table if exists public.claim_blocks cascade;
drop table if exists public.staff_links cascade;
drop table if exists public.shifts cascade;
drop table if exists public.staff cascade;
drop table if exists public.workspace_members cascade;
drop table if exists public.workspaces cascade;

drop function if exists public.get_me(uuid);
drop function if exists public.list_claims(uuid);
drop function if exists public.claim_staff(uuid);
drop function if exists public.release_staff(uuid);
drop function if exists public.create_workspace(text, int, text);
drop function if exists public.rotate_workspace(uuid, text, int, text, int, jsonb);
drop function if exists public.check_staff_key_version();
drop function if exists public.keep_a_manager();
drop function if exists public.is_member(uuid);
drop function if exists public.is_manager(uuid);
drop schema if exists private cascade;
```

（トリガー `staff_key_version`・`members_keep_a_manager`・`shifts_guard` は、表といっしょに消えます。`private` スキーマには、決まり専用の関数だけが入っています。）そのあと、手順 3 のとおり `schema.sql` をもう一度流し、手順 4 で RLS を確かめ、手順 6・7・8 をやりなおします。

### 9-c. 無料プランの止まり方と、バックアップ

- 1 週間ほど使われないと、プロジェクトが一時停止します。ダッシュボードの「Restore」で戻せます。
- 無料プランには、自動のバックアップがありません。
- 簡単なバックアップ: **Table Editor** で、表（`workspaces`・`workspace_members`・`staff`・`shifts`・`staff_links`・`claim_blocks`・`shift_periods`・`required_weekdays`・`required_dates`）を 1 つずつ開き、CSV で書き出して（Export）、学習者の管理する場所に置きます。名前は暗号文のままなので、合言葉がないと読めません。ただし `staff_links` と `workspace_members` には、アカウントと名前の行のひもづけが平文で入っています。ファイルをチャットで送ったり、公開の場所に置いたりしません。

### 9-d. RLS の簡単な自己チェック

職場に入っていない人には、行が 0 件に見えることを確かめます。**手早い確認だけです**（くわしい確かめは手順 8 の `verify-002.sql`）。SQL Editor で、次を流します。`<職場に入っていない人の UID>` は、Users にある、まだ職場に足していないアカウントの UID です。

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"<職場に入っていない人の UID>"}';
select count(*) from public.workspaces;     -- 0
select count(*) from public.staff;          -- 0
select count(*) from public.shift_periods;  -- 0
rollback;
```

0 以外が出たら、先へ進まずに、手順 4 をやりなおします。

### 9-e. 名前・期間をまちがえた、人が辞めた

**名前をまちがえてえらんだ（本人の取りちがえ）。** Yuki が SQL Editor で、そのアカウントのひもづけを消します。SQL Editor には `auth.uid()`（ログインした人）が無いので、`release_staff` は呼べません。アプリに「名前のひもづけを外す」画面を作っていれば、店長がそこで外せます。

```sql
-- メールで指す（本人がえらびまちがえたとき）
delete from public.staff_links
where user_id = (select id from auth.users where email = '<その人のログイン用メール>');

-- または、名前の行の id で指す
delete from public.staff_links where staff_id = '<staff の id>';
```

シフトは消えません。その人に、もう一度ログインして、正しい名前をえらんでもらいます。

**他人の名前を先にえらんだ（先取り）。** 外すだけだと、また同じ名前をえらべます。先に `claim_blocks` に入れてから、ひもづけを消します（アプリの `release_staff` と同じことです）。

```sql
insert into public.claim_blocks (staff_id, workspace_id, user_id)
select staff_id, workspace_id, user_id from public.staff_links
where user_id = (select id from auth.users where email = '<先取りした人のログイン用メール>');

delete from public.staff_links
where user_id = (select id from auth.users where email = '<先取りした人のログイン用メール>');
```

先取りされていたあいだに足された・消されたシフトは、店長が見直します。

**外した人に、もう一度えらばせたい。**

```sql
delete from public.claim_blocks
where user_id = (select id from auth.users where email = '<その人のログイン用メール>');
```

**受付の期間をまちがえて作った。** 消して作り直します。シフトは期間を参照していないので、消えません（日付で期間を引きます）。アプリに「期間を消す」画面が無ければ、SQL Editor で `delete from public.shift_periods where id = '<期間の id>';`（`id` は Table Editor の `shift_periods` で、はじめ・おわりの日付を見て探します）。しめきりだけのまちがいなら、消さずに店長が「しめきりを変える」で直せます。

**人が辞めたとき。** 次の 2 つを行います。
1. `workspace_members` からその人の行を消す（名前のひもづけ `staff_links` と `claim_blocks` も、いっしょに消えます）。Users からアカウントも消します。
2. 合言葉を変え、新しい合言葉を残る人に手渡しで配る（`templates/shift-privacy/README.md` の「合言葉の配り方と変え方」）。

## 10. このあと学習者が作るところ

道すじのステップが「公開して、職場の人に見てもらう」まで終わったら、次は学習者が考えて作ります（暗号化と決まりの部分 `lib/` は書きかえません）。

- 「もっとやるなら」の部品を使う画面: 外したシフトを戻す（`restoreShift`）、行ごと消す（`deleteShift`）、名前のひもづけを外す（`releaseStaff`。9-e の SQL を使わずに済みます）、期間を消す（`deletePeriod`）。
- 見た目の工夫。
- 合言葉を変える画面（人が辞めたとき）。`lib/store.js` の `changePassphrase` を使います。手順は `templates/shift-privacy/README.md` の「合言葉の配り方と変え方」にあります。
- パスワードを変える画面（いまは手順 6・7 で決めたパスワードのまま使います）。

人が辞めたときは、Yuki か店長が次を行います: `workspace_members` からその人の行を消す → Users からアカウントを消す → 合言葉を変える → 新しい合言葉を残る人に手渡しで配る。
