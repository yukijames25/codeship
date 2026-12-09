# シフト管理アプリ: 希望を入れる・しめきり・削る・不足を出す、の設計

日付: 2026-12-10 / 決めた人: オーナー（下の「オーナーが決めたこと」）。細かいところは設計者の判断（【C】の印）。
関係: `docs/superpowers/specs/2026-12-04-shift-app-privacy.md`（名前の暗号化）、`docs/superpowers/specs/2026-12-09-r4-implementation-design.md`（ひな形と道すじ）、`templates/shift-privacy/`、`content/project-templates/shift/`、`docs/shift-supabase-setup.md`

この文書は設計だけです。コードはまだ変えていません。何も動かしていません。2026-12-09 に、設計の見直し（レビュー）の指摘を入れて直した。同じ日に、店長（学習者を通して）の答え4つを入れて直した（「店長の答え」）。

## 目的と背景

オーナーから、シフト管理アプリに次の要望が来た。

1. スタッフ（バイト）が、日付と時間をえらんで、自分のシフトを入れる。
2. 店長は、入ったシフトをもとに、削る・外すことができる。いつまで入力できるか（しめきり）もえらべる。
3. 確認の画面は2つ。自分が入っている日だけの画面と、全員の画面。
4. 全員の画面では、人が足りないとき、不足をマイナスの数字で出す。
5. 要望はこのあとも増える。足しやすい設計にする。

今のひな形は「メンバーなら、だれのシフトでも足せる」形。店長とスタッフの区別も、しめきりも、人数の考えも無い。

### オーナーが決めたこと（変えない）
- むずかしい所は**部品**として渡す。アカウントとスタッフのひもづけ、権限、しめきりの守らせ方、不足の計算、暗号化。これらは `lib/` と schema に入れる。
- 学習者が作るのは、画面と、部品をつなぐ所だけ。`guide.yaml` のステップで案内する。
- ¥0 のまま（Supabase の無料枠）。
- 名前の守り方は弱めない。名前はブラウザで暗号化する。アプリに service_role キーを入れない。門は RLS。
- お試しモード（端末の中だけ、通信なし）は、ステップ1〜5の練習でそのまま動く。
- 学習者の Supabase の DB を変えるのは、メンターが SQL を手で流すときだけ。古い schema がもう流れているかもしれない。上げる道を用意する。
- 学習者が知っているのは day0〜day18 の内容だけ。map / filter / find / アロー関数は使わせない。

### 店長の答え（変えない）
1. **「削る」は2つ。** シフトを丸ごと外す、と、時間を短くする（開始・終了を変える）。店長はどちらもする。
2. **必要な人数は、ふだんは曜日で決まる。** 予約などを見て、店長が特定の日だけ変える。
3. **時間は30分きざみ**でえらぶ。
4. **スタッフは2週間ほどをまとめて出す。** しめきりの単位は月でなく、**受付の期間**（2週間ほどの日の範囲と、そのしめきり）。

## ゴール・やらないこと・失敗とみなすこと

### ゴール
- スタッフが、自分のアカウントで、自分のシフトだけを足せる・取り消せる。時間は30分きざみ。
- 店長が、受付の期間（はじめ・おわり・しめきり）を作れる。スタッフは、しめきり前の期間の日にだけ足せる・取り消せる。
- 店長が、入ったシフトを外せる。時間を変えられる。どちらも本人の画面に出る。
- 「わたし」の画面に自分の日だけ、「みんな」の画面に全員の日が出る。
- 必要な人数を、曜日ごとに決め、特定の日だけ変えられる。「みんな」の画面で、足りない日に `-1` のような数字が出る。
- 上の全部を、お試しモードだけで作って確かめられる。
- 古い schema の DB を、データを消さずに新しい形へ上げられる。

### やらないこと（今回）
- 時間帯ごとの必要な人数と不足（昼は足りて夜は足りない、の区別）。今回は1日単位（確認したいこと3）。あとで足せる形にする（§8）。
- 時間を変える前の記録（履歴）。変えたら前の時間は残らない。
- 期間のはじめ・おわりを後から動かすこと（消して作り直す。「もっとやるなら」）。
- 承認の手順（希望 → 承認 → 確定 のボタン）。しめきりを過ぎて残ったものが確定。
- 通知（メール・プッシュ）。
- シフトの交代、メモ。
- 日をまたぐシフト（終了は開始よりあと、だけ）。24時までは、終了に `00:00` を入れる（部品が `24:00` に直す。確認したいこと4）。
- 名前をみとめる手順（店長の承認）。入口だけ用意する（確認したいこと1）。

### 失敗とみなすこと（動いていても失敗）
- スタッフが、API を直接たたいて、他人のシフトを足せる・消せる（他人の名前を先にえらんだ場合は別。確認したいこと1）。
- 端末の時計を変えると、しめきりを過ぎても入力できる。期間の外の日に入力できる。
- 名前、または名前を書ける自由な文字の欄が、平文で DB に入る。
- スタッフが、「どのアカウントが、どの名前か」の対応を読める。または、他人が外されたことを知れる。
- 断られた操作が、画面では成功したように見える。
- 上げる SQL を流すと、前のデータが消える。
- ステップ1〜5を終えた学習者が、作り直しになる。または、部品の入れかえで学習者の書いたファイルが変わる。
- 道すじの文に、完成したコードが入る。

## 制約

- 学習者の道具: 変数、if、for、配列、オブジェクト、関数、DOM（`getElementById`・`createElement`・`appendChild`・`textContent`・`hidden`）、`click` イベント、`localStorage`、async/await と try/catch/finally、基本の import。
- レッスンで**教えていない**もの: ループの中で作ったボタンごとの処理（クロージャ、`event.target`、`dataset`）、`change` イベント、`<input type="month">`、`classList` / `className`、`&&`・`||`・`!`・`continue`・`break`、マイナスの数、`{ 名前 }` の省いた書き方、JavaScript から `select.value` に入れること。**ヒントは、入れ子の `if` と `=== true` / `=== false` / `=== null` で書く。**
- 道すじのテストの決まり: 完成コードなし。本文に `function 名前(`・`addEventListener(`・`=>` を書かない。ヒントのコードは2行まで。`lib/` は `templates/shift-privacy/` と同じ中身。
- 画面は 390px 幅で横スクロールなし。
- Supabase は無料枠。Edge Functions、cron、service_role キーは使わない。
- PostgREST は1回に 1000 行まで。読むときは期間で区切る（期間は31日まで）。

## 検討した案

3つの案を作り、3つの観点（安全・初心者の作りやすさ・要望との合い方）で採点した。

| 案 | 要点 | 点（安全 / 初心者 / 要望） |
|---|---|---|
| A 最小 | 表を足さない。列を4つ足す。しめきりは職場に1組の日付。削るのは行の削除。全体表は部品1つ | 6.5 / 6.5 / 8 |
| B 初心者優先 | シフトに状態（active / cut）。月ごとのしめきり。行の操作は「select とボタン」。お試しで役をその場で切りかえ | 5.5 / 8 / 7 |
| C 安全優先 | 名前は本人が登録。店長が決めた時間帯からえらぶ。しめきりは決めるまで閉じる。トリガーで固める | 7.5 / 4.5 / 5 |

**選んだもの: A を土台にする。** 合計点がいちばん高い。要望5点を、いちばん少ない部品で満たす。ステップ1〜5の作りに触らない。上げる SQL でデータが消えない。

A の弱い所は、B と C から移して直した。

- B から: 行の操作は select とボタン。しめきりを表で持つ（店長の答えで、月ごとから受付の期間ごとに変えた）。schema の番号を返す。お試しで役をその場で切りかえ。「店長が外しました」の表示。
- C から: 過去の日はスタッフが触れない。外された日は入れ直せない。時間の列に形の検査。更新できる列をしぼる。断られて0行のときを見つける。2アカウントでの手の確かめ。自由な文字は必ず暗号化、の決まり。期間が無い日は閉じる（店長の答えのあとで移した）。

**C を土台にしなかった理由:** 時間帯からえらぶ形は、要望1「日付と時間をえらぶ」とずれる。ステップ4・5を作り直させる。上げる SQL がいちばん危ない。
**B を土台にしなかった理由:** 表3つ・関数20個ほどで、要望より大きい。しめきりが「決めなければ過去も開く」。外した日を入れ直せる。

## 設計

### 1. 全体の考え方
- シフトは今までどおり `shifts` の1行。**希望も確定も同じ行**。しめきりの前は「希望」、過ぎたら「確定」と呼ぶだけ。
- 店長が削るときは2通り。
  - **外す:** 行を消さず、状態を `cut`（外した）にする。本人には「店長が外しました」と出る。全体表と人数には数えない。
  - **時間を変える:** 行の開始・終了を書きかえ、`edited`（店長が変えた）を true にする。前の時間は残さない。本人には「店長が時間を変えました」と出る。長くするのも許す【C】。
- まちがえて外したとき: 店長が戻す（`restoreShift`。または同じシフトを足し直すと、部品が戻す）。時間のまちがいは、店長がもう一度変える。
- スタッフが自分で取り消すときは、行を消す（しめきり前だけ）。店長が外した・時間を変えた行は、スタッフは取り消せない【C】。
- **受付の期間【C】:** 店長が「はじめ・おわり・しめきり」を決めて作る。スタッフが入れられるのは、**しめきり前の期間の中の、今日以後の日だけ**。どの期間にも入っていない日は、スタッフは入れられない。期間は重ならない。31日まで。
- アカウントとスタッフのひもづけは、**本人が最初に1回、自分の名前をえらぶ**。店長はまちがいを外せる。
- 守るのはすべてサーバー（RLS と関数）。ブラウザ側の検査は、親切なメッセージのためだけ。日付としめきりは、ブラウザでは決めない（端末の時計がずれていると、まちがって断るため）。**サーバーの時計（日本時間）が決める。店長はしめきりにしばられない。**
- 同じ決まりを `lib/rules.js` に1つ書き、お試しモードはそれで同じように断る。

### 2. データの形と schema の変更

足すもの・変えるもの。消す列や表は無い。

**shifts（変える）**
- `status text not null default 'active' check (status in ('active','cut'))` を足す。
- `edited boolean not null default false` を足す。店長が時間を変えたら true。false に戻ることはない（トリガー）。
- `start_time`・`end_time` に検査を足す（名前は `shifts_time_format`・`shifts_time_order`）: 開始は `^([01]\d|2[0-3]):(00|30)$`、終了は `^(([01]\d|2[0-3]):(00|30)|24:00)$`（30分きざみ。終了だけ `24:00` を許す）、かつ `start_time < end_time`（文字のくらべで正しく働く）。今は検査のない `text` で、名前を書きこめる抜け道になっている。これをふさぐ。
- 一意の索引 `shifts_no_duplicate on shifts (staff_id, date, start_time, end_time)`。同じ行を何度も足せないようにする。時間が重なるだけの行（09:00〜17:00 と 10:00〜12:00）は許す。
- `create index shifts_by_day on shifts (workspace_id, date)`。

**staff_links（新しい表）** アカウントとスタッフのひもづけ。
- `staff_id uuid primary key`、`workspace_id uuid not null`、`user_id uuid not null`。
- `foreign key (staff_id, workspace_id) references staff (id, workspace_id) on delete cascade`。
- `foreign key (workspace_id, user_id) references workspace_members (workspace_id, user_id) on delete cascade`。メンバーから外すと、ひもづけも消える。
- `unique (workspace_id, user_id)`。1つのアカウントは、1つの職場で名前を1つだけ。
- RLS を有効にする。**ポリシーは1つも置かない。** さらに `revoke all … from public, anon, authenticated`。読み書きは下の関数だけが行う。
  - 【C】`staff` に `user_id` の列を足す案はやめた。`staff` は全メンバーが読めるので、対応が見えてしまう。

**claim_blocks（新しい表）** 店長に外されたアカウントが、同じ名前をえらび直せないようにする。
- `staff_id`・`workspace_id`・`user_id`。`primary key (staff_id, user_id)`。外部キーは staff_links と同じ2つ（どちらも cascade）。
- 権限は staff_links と同じ（ポリシーなし、revoke all、関数だけ）。

**shift_periods（新しい表）** 受付の期間としめきり【C】。
- `id uuid primary key default gen_random_uuid()`
- `workspace_id uuid not null references workspaces (id) on delete cascade`
- `start_date date not null`、`end_date date not null`、`deadline date not null`
- `shift_periods_range`: `start_date <= end_date and end_date - start_date <= 30`（31日まで）。しめきりと期間の前後は検査しない（どの日付でもよい）。
- `shift_periods_no_overlap`: `exclude using gist (workspace_id with =, daterange(start_date, end_date, '[]') with &&)`。同じ職場で期間が重ならない。二人が同時に作っても守れる。`create extension if not exists btree_gist with schema extensions` が要る（Supabase の無料枠で使える）。
- 期間を消しても、シフトは消えない（シフトは期間を参照しない。日付で期間を引く）。

**required_weekdays（新しい表）** 曜日ごとの必要な人数。
- `workspace_id uuid not null references workspaces (id) on delete cascade`
- `weekday smallint not null check (weekday between 0 and 6)`（0 が日曜）
- `required int not null check (required between 0 and 99)`
- `primary key (workspace_id, weekday)`。行が無い曜日は1人。

**required_dates（新しい表）** 特定の日だけの必要な人数（曜日の数より優先）。
- `workspace_id`・`date date not null`・`required`（同じ検査）。`primary key (workspace_id, date)`。
- 時間帯を足すときは、2つの表に `band` の列を足し、主キーに入れる（§8）。

どの新しい表も、`alter table … enable row level security` を必ず書く。**表の権限もはっきり書く**（Supabase の既定にたよらない）: 新しい表は全部 `revoke all … from public, anon`。`shift_periods`・`required_weekdays`・`required_dates` は authenticated に `select, insert, update, delete` だけ grant する。

**平文で増えるもの:** 状態、店長が変えたかどうか、期間としめきりの日、必要な人数、アカウントとスタッフのひもづけ。自由な文字の列は1つも足さない。
**ひもづけの重み（確認したいこと2）:** 今の DB では、ログインのメールと、名前の行・シフトの日時はどこでも結びついていない。`staff_links` はこれを平文で結ぶ。DB を見られる人（漏れたとき、ダッシュボードを見る学習者と Yuki）には「このメールの人は、この日のこの時間に働く」がわかる。自分の分だけ足せるようにするには、避けられない。

### 3. RLS と RPC

関数はすべて `security definer`・`set search_path = ''`。public と anon から実行権を外し、authenticated にだけ与える。`auth.uid()` が null なら、最初に断る。

**助けの関数（ポリシー専用）** `private` スキーマに置く（`create schema if not exists private`。API に出ないので `/rpc` から呼べない。authenticated には usage と execute だけ）。念のため、**どれも中で呼んだ人を確かめる**（スキーマが API に出されても漏れない）。今ある `is_member`・`is_manager` は public のまま。
- `private.today_jst() returns date` … `(now() at time zone 'Asia/Tokyo')::date`。
- `private.my_staff_id(p_workspace uuid) returns uuid` … 自分がメンバーで、`staff_links` に自分の行があればその `staff_id`。なければ null。**ひもづけの入口はここ1つ**（承認を足すときも、ここだけ変える）。
- `private.entry_open(p_workspace uuid, p_date date) returns boolean` … メンバーでなければ false。次の全部が成り立つとき true。
  - `p_date >= today_jst()`（過去の日は開かない）。
  - その職場に、`start_date <= p_date <= end_date` の `shift_periods` の行がある。
  - その行で `today_jst() <= deadline`。
- `private.day_locked(p_staff uuid, p_date date) returns boolean` … その人のその日に、`cut` の行か `edited` の行がある（店長が手を入れた日）。**呼んだ人が、その職場の店長か、`p_staff = my_staff_id(職場)` のときだけ**本当の答えを返す。ほかは false（スタッフの insert は自分の id しか聞かないので、ポリシーはそのまま働く）。
- `private.day_rows(p_staff uuid, p_date date) returns int` … その人のその日の行の数（`cut` もふくむ）。確かめは `day_locked` と同じ。ほかは 99。
- `private.can_change_shift(p_workspace uuid, p_staff uuid, p_date date, p_status text, p_edited boolean) returns boolean` … 次のどちらか。
  - `is_manager(p_workspace)`。
  - `is_member(p_workspace)` かつ `p_staff = my_staff_id(p_workspace)` かつ `p_status = 'active'` かつ `p_edited = false` かつ `entry_open(p_workspace, p_date)`。

**ポリシー**

| 表 | select | insert | update | delete |
|---|---|---|---|---|
| staff | メンバー（今のまま） | 店長だけ | 店長だけ | 店長だけ |
| shifts | メンバー、かつ（`active`、または店長、または自分の行） | `can_change_shift(…)`、かつ（店長、または `not day_locked(staff_id, date)`）、かつ `day_rows(staff_id, date) < 4` | 店長だけ | `can_change_shift(…)` |
| shift_periods / required_weekdays / required_dates | メンバー | 店長だけ | 店長だけ | 店長だけ |
| staff_links / claim_blocks | なし | なし | なし | なし |
| workspace_members | **自分の行、または店長**（せばめる） | 今のまま | 今のまま | 今のまま |
| workspaces | 今のまま | 今のまま | 今のまま | 今のまま |

- ポリシーの名前は今のまま使う（`staff_select`・`shifts_insert` など。新しい表は `表名_操作`）。
- スタッフは、外された行（`cut`）を自分の分だけ読める。ほかの人が外されたことは読めない（select でも、関数でも）。
- スタッフには shifts の update が無い。日付や時間を動かして、しめきりや店長の決定をすり抜けることはできない。
- 外された日・時間を変えられた日は、スタッフが入れ直す・足すことができない（`day_locked`）。店長が変えた行は、スタッフは取り消せない（`p_edited`）。
- 同じ人・同じ日は4行まで。少しずつずらして無料枠を埋めることはできない。
- `members_select` をせばめる: スタッフは、ほかの人のアカウント id も読めなくなる。lib は `workspace_members` を読んでいないので、動きは変わらない。

**トリガー**
- `shifts_guard`（before update）: `id`・`workspace_id`・`staff_id`・`date` が1つでも変わっていたら断る。店長でも同じ。`start_time`・`end_time` が変わったら `new.edited := true`。`new.edited := old.edited or new.edited`（false に戻さない）。連れて消える（cascade）のは delete なので、このトリガーは通らない。
- 今ある `check_staff_key_version` はそのまま。

**RPC**
- `public.get_me(p_workspace uuid) returns jsonb` … `{ "role": "manager" | "member", "staff_id": uuid | null, "schema_version": 2 }`。メンバーでなければ例外。
- `public.list_claims(p_workspace uuid) returns table (staff_id uuid, mine boolean)` … もうえらばれた名前の id の一覧。メンバーだけ。アカウント id は返さない。
- `public.claim_staff(p_staff uuid) returns void`
  - 職場は、引数でなく **staff の行の `workspace_id`** から引く。その行を `for update` でロックする。
  - staff が無い、その職場のメンバーでない、`claim_blocks` に自分の行がある、のどれでも**同じ文**「その名前は、えらべません。店長に聞いてください」（id があるかを外から調べられないように）。
  - もうえらばれていたら「その名前は、ほかの人がえらんでいます」。
  - 自分がもう名前を持っていたら「もう自分の名前をえらんでいます」。
  - `staff_links` に行を足す。
- `public.release_staff(p_staff uuid) returns void` … staff の行から職場を引き、**その職場の店長**であることを確かめる。ちがえば「これは店長だけができます」（staff が無いときも同じ文）。ひもづけが無ければ「その名前は、まだえらばれていません」。`staff_links` の行を消し、外されたアカウントを `claim_blocks` に足す。シフトは消えない。

`get_me`・`list_claims` は、メンバーでなければ例外。RPC は public に置くこの4つだけ。

期間と必要な人数は RPC にしない。店長だけが書ける表にした。項目が増えても、関数の引数を変えずに済む。

### 4. 旧 schema からの移行 SQL の方針

- `templates/shift-privacy/schema.sql` … 新しく入れる人むけ。**いつも最後の形**に書き直す。
- `templates/shift-privacy/upgrade-002-requests.sql`（新しい）… 古い形（版1）の DB を版2へ上げる。メンターが SQL Editor で手で流す。
- 決まり（schema.sql の頭に書く）: 新しく入れるなら schema.sql だけ。もう入っているなら upgrade を番号の順に。**どの upgrade も、2回流しても安全。**

upgrade-002 の中身（1つのトランザクション。途中で止まれば、何も変わらない）:
1. 先に調べる。(a) 同じ `(staff_id, date, start_time, end_time)` の行、(b) 形の合わない時間（空、30分きざみでないものもふくむ。古いアプリは 09:15 や 23:59 を受け入れていた）の行、(c) `start_time >= end_time` の行（古いアプリは 22:00〜05:00 を受け入れていた）。1つでもあれば `raise exception` で**何も変えずに止まる**。種類ごとの件数、見つける SQL、直し方（(b) は店長と決めて30分に合わせる。23:59 は 24:00。(c) は 0時で2行に分けるか、終了を 24:00 にする）をメッセージに出す。勝手に消さない・直さない。
2. `create schema if not exists`、`create extension if not exists btree_gist with schema extensions`、`add column if not exists`、`create table if not exists`、`create index if not exists`（一意の索引もこれ）。
3. 検査（check）・除外（exclude）・外部キーは、名前を固定して `drop constraint if exists` → `add constraint`。
4. 関数は `create or replace function`。トリガーは `drop trigger if exists` → `create trigger`。
5. ポリシー: `staff`・`shifts`・`workspace_members` と新しい表のポリシーを、**`pg_policies` から名前に関係なく全部落として**（do ブロックのループ）作り直す。ポリシーは OR で効くので、古いものが1つ残ると新しい決まりが黙って無効になる。
6. 表と関数の実行権の revoke / grant。
7. **最後に自分で確かめる。** 表ごとのポリシー名の集まりが期待どおりでなければ `raise exception` で全体を取り消す（目で見る select にしない）。通ったら、まだ名前をえらんでいない人数を出す。

`schema.sql` と upgrade は、関数を同じ名前・同じ中身で持つ（書き方が `create function` か `create or replace` かは問わない）。

上げたあとの変化:
- 行は消えない。暗号文にも触らない。前のシフトは全部 `active`、`edited` は false。
- 期間は無い。必要な人数はどの曜日も1。名前はだれもえらんでいない。**この時点で、前のシフトはどれも「先に名前をえらんだ人のもの」になる。** だから上げた日は、店長の前で全員が自分の名前をえらぶ（手順書に書く）。
- **動きが変わる所（メンターが職場に伝える）:** スタッフは、スタッフの追加と、他人のシフトの追加ができなくなる。名前を1回えらぶまで、自分のシフトも足せない。**店長が受付の期間を作るまで、スタッフは何も入れられない。** 時間は30分きざみ。
- 古いアプリのまま新しい DB を使うと、店長は動くが、スタッフは読むだけになる。上げる作業は、新しいアプリを公開するのと同じ日に行う。
- 新しいアプリが古い DB に当たると、`get_me` が見つからない（PGRST202）。部品が「データベースの準備が古いです。Yuki に知らせてください」と出す。出るのは、合言葉を入れてシフトの画面をひらく時（`getMe` を呼ぶ時）。
- upgrade-002 は、古い DB があるか分からなくても用意する。

### 5. lib の API

元は `templates/shift-privacy/`。`content/project-templates/shift/lib/` は同じ中身の写し。日付は `"YYYY-MM-DD"`、時間は `"HH:MM"`（30分きざみ。終了だけ `"24:00"` もある）。期間は `{ id, start, end, deadline }`。断るときは、日本語の `message` を持つ `Error` を投げる。

#### lib/rules.js（新しいファイル。import なし。計算と決まりだけ）
- `todayJst(now = new Date())` → `string` 日本の今日。
- `weekdayOf(date)` → `"日" | "月" | … | "土"`
- `daysBetween(start, end)` → `string[]` 両端をふくむ。
- `isTimeOk(time, isEnd)` → `boolean` 30分きざみ。`isEnd` のときだけ `"24:00"` も通す。SQL の `shifts_time_format` と同じ。
- `periodOf(periods, date)` → 期間 `| null` その日をふくむ期間。
- `isEntryOpen(periods, date, today)` → `boolean` `entry_open` と同じ3つの条件。
- `canChangeShift(me, row, periods, today)` → `{ ok: boolean, reason: string }` `can_change_shift` と同じ。取り消し（delete）に使う。`me` は `{ role, staffId }`、`row` は `{ staffId, date, status, edited }`。
- `canAddShift(me, row, periods, today, dayRows)` → `{ ok, reason }` 足すとき。`dayRows` は、その人のその日の行（`cut` もふくむ）。`canChangeShift` に、店長が手を入れた日・同じシフト・1日4つまで、を足したもの。
- `requiredFor(required, date)` → `number` `required` は `{ weekdays: number[7], dates: { date, required }[] }`。日の上書きがあればそれ、無ければ曜日の数。**必要な人数の決め方を変えるときは、ここだけ変える。**
- `summarizeDays(period, shifts, required)` → `{ date, required, count, diff }[]`

**断る理由の順（いくつも当てはまるときは、上のものを返す）。** 同じ表のテストのケース表も、この順で書く。店長は 1・7 だけ受ける（足すとき、同じ行が `cut` なら「戻す」になる）。

| # | 条件 | 文 |
|---|---|---|
| 1 | 店長だけの操作を、スタッフがした | これは店長だけができます |
| 2 | 名前をえらんでいない | 先に、自分の名前をえらんでください |
| 3 | 自分の行ではない | 自分のシフトではありません |
| 4 | 今日より前の日 | 過ぎた日は、入れられません |
| 5 | どの期間にも入っていない / しめきりを過ぎた | 受付の期間ではありません / しめきりを過ぎています |
| 6 | （足すとき）その日に店長が手を入れた行がある / （取り消すとき）店長が時間を変えた行 | この日は、店長が決めています / 店長が時間を変えたシフトは、取り消せません。店長に言ってください |
| 7 | （足すとき）同じシフトがある / もう4つある | 同じシフトが、もう入っています / 1日に入れられるのは4つまでです |

#### バックエンドの約束（local・memory・supabase が同じ名前で持つ）
今ある7つ（`getWorkspace`・`putWorkspace`・`listStaff`・`putStaff`・`listShifts`・`putShift`・`replaceAll`）は残す。変わる所と足す所:

- `listShifts(from?, to?)` → `Promise<{ id, staffId, date, start, end, status, edited }[]>` 日付の範囲（両端をふくむ）。日付・開始の順。**引数なしは、今までどおり全部を返す**（ステップ5のコードがそのまま動く）。supabase は 1000 行ずつ読みつぐ。
- `putShift(row)` → `Promise<void>` **足すだけ**にする（今の upsert をやめる。スタッフには update が無いため）。
- `getMe()` → `Promise<{ role: "manager" | "member", staffId: string | null, trial: boolean }>`
- `setTrialRole(role)` → `Promise<void>` お試しだけ。supabase は「お試しモードだけで使えます」を投げる。
- `listClaims()` → `Promise<{ staffId: string, mine: boolean }[]>`
- `claimStaff(staffId)` → `Promise<void>`
- `releaseStaff(staffId)` → `Promise<void>` rpc `release_staff`。断るのは関数の例外。
- `deleteShift(id)` → `Promise<void>`
- `setShiftStatus(id, status)` → `Promise<void>`
- `setShiftTime(id, start, end)` → `Promise<void>` 店長。`edited` はサーバー（お試しでは local-backend）が立てる。
- `listPeriods()` → `Promise<{ id, start, end, deadline }[]>`
- `putPeriod({ start, end, deadline })` → `Promise<void>` 足すだけ。
- `setPeriodDeadline(id, deadline)`・`deletePeriod(id)` → `Promise<void>`
- `getRequired(from, to)` → `Promise<{ weekdays: number[], dates: { date, required }[] }>` `weekdays` は日〜土の7つ（行が無い曜日は1）。`dates` は範囲の中だけ。
- `putWeekdayRequired(weekday, required)`・`putDateRequired(date, required)`・`deleteDateRequired(date)` → `Promise<void>` 曜日は 0〜6。

supabase-backend.js の決まり:
- `getMe` は rpc `get_me`。関数が無い（PGRST202）、または `schema_version` が2より小さいとき「データベースの準備が古いです。Yuki に知らせてください」。**職場がまだ無いとき（店長の最初のログイン。職場の id が null）は、rpc を呼ばずに `{ role: "manager", staffId: null, trial: false }` を返す。**
- `unwrap` を広げて、`error.code` を見る（今は `message` だけ）。PGRST202 → 上の文。42501 → 「しめきりを過ぎているか、受付の期間の外か、自分のシフトではありません」。23505 → 「同じシフトが、もう入っています」。23P01 → 「ほかの期間と重なっています」。23514 → 「入れた値の形がちがいます」。関数の例外（日本語の文）は、そのまま出す。
- `deleteShift`・`setShiftStatus`・`setShiftTime` は、変わった行を受け取る（`.select("id")`）。**0行なら 42501 と同じ文で投げる。** RLS は断ってもエラーを返さないことがあるため。`releaseStaff` は rpc なので、この決まりの外。

local-backend.js:
- `createLocalBackend(storage, prefix = "shift-privacy:", options = {})`。`options.now` はテスト用の時計で、`() => Date` の関数。
- 新しいキー `${prefix}extra` に `{ role, myStaffId, periods, required }` を持つ。`core` とは別なので、`replaceAll` で消えない。
- 前のデータはそのまま読める。足りない値は既定（役は店長、状態は `active`、`edited` は false）。**古い行は検査しない**（重なった行、30分きざみでない行、終了が開始より前の行も、そのまま出す）。決まりは、新しい書きこみだけに当てる。
- 書きこみは `rules.js` で検査し、サーバーと同じものを断る（期間の重なり・31日・時間の形もふくむ）。理由は上の表の文。**これは練習のためで、守りではない。**
- `setTrialRole` は、どちらの役に切りかえても、えらんだ名前を外す（`myStaffId = null`）。切りかえるたびに、名前をえらぶ所を練習できる。シフトは残るので、同じ名前をえらび直せば、前のシフトが出る。
- 端末が1つなので、`listClaims` が返すのは自分の分だけ。「ほかの人がえらんだ名前」は、お試しでは出ない。
- `getMe` は `trial: true`。

memory-backend.js: テスト専用（学習者の `lib/` には入れない。`LIB_FILES` に足さない）。`createMemoryBackend({ role, staffId, now })`。テストから役と名前を変えられる。`getMe` は `trial: true`。

`templates/shift-privacy/` の `demo/` は、新しい約束で動くように最小の直しだけ。`README.md` の API の表は新しくする。

#### lib/store.js（学習者が呼ぶ所）
変えない: `setupWorkspace`・`unlock`・`changePassphrase`。

少し変わる:
- `addStaff(backend, key, name)` … 今ある名前を復号してくらべ、前後の空白を取って同じなら「同じ名前の人が、もういます。見分けられる名前にしてください」。今ある重なりはそのまま。
- `listStaffNames(backend, key)` → `Promise<{ id: string, name: string | null, claimed: boolean, mine: boolean }[]>` 項目が2つ増えるだけ。
- `addShift(backend, { staffId, date, start, end })` → `Promise<ShiftRow>` 形は同じ。店長むけ（代わりに入れる）。同じシフトが `cut` で残っていたら、足さずに `active` に戻す。30分きざみでなければ断る。終了の `"00:00"` は `"24:00"` に直す（時間を受け取る部品は全部同じ）。

新しい。**名前は、学習者が自分の変数や関数にうっかり付けない形にした**（期間の部品は `listPeriods`・`addPeriod`。`period` や `periods` は学習者が使えるように空けておく）。期間を取る部品は、引数の並びを `(backend, periodId, …)` か `(backend, key, periodId)` にそろえる。`periodId` は期間の select の `.value` をそのまま渡す。

| 関数 | 戻り値 | 説明 |
|---|---|---|
| `getMe(backend)` | `Promise<{ role, staffId, trial }>` | 自分の役（`"manager"` / `"member"`）と、えらんだ名前（無ければ `null`） |
| `setTrialRole(backend, role)` | `Promise<void>` | お試しで役を切りかえる |
| `claimStaff(backend, staffId)` | `Promise<void>` | 自分の名前をえらぶ。店長もえらべる |
| `listPeriods(backend)` | `Promise<{ id, start, end, deadline, label }[]>` | 期間の一覧。まだ終わっていないものを、はじめの早い順に先に。終わったものはそのあと、新しい順【C】。`label` は `"1/1(金)〜1/14(木) しめきり 12/25"` |
| `addPeriod(backend, { start, end, deadline })` | `Promise<void>` | 店長。期間を作る |
| `setPeriodDeadline(backend, periodId, date)` | `Promise<void>` | 店長。しめきりを変える（のばす・早める） |
| `addMyShift(backend, periodId, { date, start, end })` | `Promise<ShiftRow>` | 自分のシフトを足す。`date` が期間の中に無ければ断る |
| `listMyShifts(backend, periodId)` | `Promise<{ id, date, start, end, status, edited, canCancel: boolean, label: string, note: string }[]>` | 自分の分だけ。日付・開始の順。`label` は `"1/5(火) 09:00〜17:00"`。`note` は `""`・`"店長が外しました"`・`"店長が時間を変えました"`。名前をえらんでいなければ `[]` |
| `cancelMyShift(backend, shiftId)` | `Promise<void>` | 自分のシフトを取り消す（行を消す） |
| `getEntryStatus(backend, periodId)` | `Promise<{ deadline: string, open: boolean, text: string }>` | 表示用（下） |
| `setWeekdayRequired(backend, weekday, required)` | `Promise<void>` | 店長。曜日の必要な人数。`weekday` は `"日"`〜`"土"`（option の文字をそのまま） |
| `setDayRequired(backend, date, required)` | `Promise<void>` | 店長。その日だけの必要な人数 |
| `clearDayRequired(backend, date)` | `Promise<void>` | 店長。その日を曜日の数に戻す |
| `listDayBoard(backend, key, periodId)` | `Promise<{ date, label, required, special: boolean, count, diff, short: boolean, shortText: string, who: string, shifts: { id, staffId, name, start, end, mine }[] }[]>` | 全体表。期間の全部の日。`label` は `"1/5(火)"`。`special` はその日だけの人数のとき。`who` は `"さとう 09:00〜17:00、たなか 13:00〜18:00"`（いなければ `""`）。`shortText` は足りない日だけ `"-1"`、ほかは `""` |
| `listAllShifts(backend, key, periodId)` | `Promise<{ id, staffId, name, date, start, end, status, edited, label, note }[]>` | 店長の一覧。外した行もふくむ。`label` は `"1/5(火) 09:00〜17:00 さとう"`。`note` は `""`・`"外した"`・`"時間を変えた"` |
| `cutShift(backend, shiftId)` | `Promise<void>` | 店長が外す |
| `changeShiftTime(backend, shiftId, { start, end })` | `Promise<void>` | 店長が時間を変える（短くする・のばす） |
| `restoreShift`・`deleteShift`（`backend, shiftId`）、`releaseStaff(backend, staffId)`、`deletePeriod(backend, periodId)` | `Promise<void>` | 店長が戻す・行ごと消す・ひもづけを外す・期間を消す。道すじでは使わない（「もっとやるなら」と手順書） |

- **`open`（その期間に、今の自分が入れられるか）:** 店長ならいつも true。スタッフは、今日がしめきり以前 かつ 期間のおわりが今日以後。期間の中の過ぎた日は、`open` が true でも入れられない（足すときに断られる）。
- **`text`（上から当てはまるもの）:** 「この期間は、もう終わっています」→「1/1〜1/14 分は 12/25 まで」（月/日。年は出さない）→「しめきりました」。
- `canCancel` は、今その行を自分で取り消せるか（`active`、かつ（店長、または `edited` が false で `isEntryOpen`））。学習者は日付をくらべない。
- 読めない名前は `"（読めない名前）"`。同じ人が同じ日に2回入っていれば、`who` には2回出て、`count` は1人。
- 並べかえ、数え上げ、期間の日の並び、必要な人数の引き方は、全部 lib の中。学習者は、返ってきた配列を for で回すだけ。**どの画面も、ループは1重で書ける。**
- `shifts`（入れ子の配列）と `special` は、あとの拡張と「もっとやるなら」のために入れておく。道すじでは使わない。
- 呼び方のまちがいは、英語の TypeError でなく日本語で断る: `periodId` が空・見つからない →「期間をえらんでください」。`key` が無い →「鍵（key）を渡してください」。

**先の検査（store.js）と、サーバーにまかせる所:**
- store.js が先に断るのは、**端末の時計に関係ない**ものだけ: 空の欄、30分きざみでない時間、終了が開始以前、表示中の期間でない日付、名前をえらんでいない、店長が手を入れた日、同じシフト、1日4つ（自分の行を読んで `rules.js` で見る）、期間の形（31日まで、ほかの期間と重なる）。
- 今日との前後としめきりは、先に断らずに送る。本番ではサーバーが決め、文は 42501 のまとめた文になる。お試しでは local-backend が `rules.js` で断り、細かい文（「過ぎた日は、入れられません」など）が出る。
- 同じ表のテストがくらべるのは、**通す・断るだけ**（文はくらべない）。

メッセージ（上の理由の表のほかに、store.js が出すもの）:
- 「日付と時間を入れてください」「時間は30分きざみで入れてください（例: 09:00、09:30）」「終わりの時間は、始まりより後にしてください（24時までは、終了に 00:00）」
- 「表示している期間（1/1〜1/14）の日付を入れてください」
- 「はじめ・おわり・しめきりを入れてください」「おわりは、はじめと同じ日か後にしてください」「期間は31日までにしてください」「ほかの期間と重なっています」
- 「名前をえらんでください」「シフトをえらんでください」「曜日をえらんでください」（select が空のまま押したとき）
- 「ひとケタか2ケタの数を入れてください」（必要な人数が `""`・`"1.5"`・`"abc"` など）

### 6. お試しモードの扱い
- 始めたときの役は**店長**。ステップ1〜5（合言葉、名前を足す、シフトを足す）は、今と同じに動く。
- 新しいステップで、お試しだけの切りかえの行を作る。`[店長 ▼] [切りかえる]`。読みこみ直しも、合言葉の入れ直しも要らない。
- 役を切りかえると、名前は「まだえらんでいない」に戻る。「わたし」に名前をえらぶ欄が出る。本番と同じ部品（`claimStaff`）。別の人を試すときは、もう一度切りかえる。
- 期間、しめきり、必要な人数、不足、店長が変えた時間も、端末の中だけで本番と同じに動く。時計は端末のもの。
- 本番では `me.trial` が false。切りかえの行を `hidden` にする。学習者が書く分かれ道は、この1つだけ。
- 道すじに1文入れる:「お試しの役は練習用です。本番では、サーバーが役を決めます」。

### 7. 画面とスケッチ

今ある画面（設定・ログイン・合言葉を決める・ひらく）は変えない。ステップ5までに作った要素の id（`staff-name`・`staff-button`・`shift-staff`・`shift-date`・`shift-start`・`shift-end`・`shift-button`・`shift-table`）も変えない。それらは「店長」の区切りに入る。

ひらいたあと、3つのボタンで区切りを切りかえる（`hidden`）。`[わたし] [みんな] [店長]`。「店長」は、役が店長のときだけ出す。期間は共通で、`期間 [1/1(金)〜1/14(木) しめきり 12/25 ▼] [表示する]`。期間が1つも無いとき「受付の期間は、まだありません（店長がつくります）」。

**名前をえらぶ**（「わたし」の中。`me.staffId` が null のとき。**役は見ない**ので、学習者の if は1つ）
```
自分の名前をえらんでください
[ 名前 ▼ ]  [この名前にする]
※ まちがえたら、店長に言ってください
```
- 名前をえらぶまで、「わたし」の入力の欄と一覧は隠す。
- えらべるのは、まだだれもえらんでいない名前だけ（`claimed` が false）。読めない名前は、ステップ4と同じ扱い。
- 1つも無いとき:「店長に名前を足してもらってください」。
- 店長も同じ欄でえらべる。えらばなくても、「みんな」と「店長」は使える。
- 同じ名前の人は見分けられないので、`addStaff` が同じ名前を断る。

**お試しのときだけ**（区切りのボタンの上）
```
お試し: [店長 ▼]  [切りかえる]
```

**スタッフ: わたし（希望を入れる・自分のシフト）**
```
1/1〜1/14 分は 12/25 まで
日付 [____]  開始 [__:__]  終了 [__:__]   ← 時間は step="1800"（30分きざみ）
[シフトを入れる]              ← しめきり後は、入力の欄ごと隠す

わたしのシフト
・1/5(火) 09:00〜17:00
・1/8(金) 13:00〜18:00  店長が外しました
・1/9(土) 10:00〜15:00  店長が時間を変えました
・1/12(火) 17:00〜24:00

取り消す: [1/5(火) 09:00〜17:00 ▼]  [取り消す]
```
- 時間の欄は `<input type="time" step="1800">`。手で打てば 09:15 も入るので、部品とサーバーでも断る。
- 一覧は `<ul>`。各行は `label` のあとに `note` を付ける（ふだんは空）。空のとき「この期間は、まだ入っていません」。
- 取り消しの select には、`canCancel` が true の行だけ入れる。
- `status.open` が false のときは、入力の欄を `hidden` にして `status.text` だけ出す。**`disabled` は使わない。** `disabled` は2回押し防止（押したら true、終わったら false）が使っていて、処理のたびに押せる状態へ戻ってしまうため。

**みんな（全体表と不足）**
```
期間 [1/1(金)〜1/14(木) しめきり 12/25 ▼] [表示する]
日付     | 入る人                              | 不足
1/5(火)  | さとう 09:00〜17:00、たなか 13:00〜18:00 |
1/6(水)  |                                     | -2     ← 赤
1/7(木)  | さとう 09:00〜17:00                   | -1     ← 赤
```
- 3列の表。幅は 64px / 残り / 44px ほど。名前は折り返す。
- 不足の欄は、`diff` が0より小さいときだけ数字を出す。赤にするクラスを付ける。
- 外された行は出ない。数えない。時間を変えた行は、変えたあとの時間で出る。

**店長**
```
スタッフを足す   名前 [____] [足す]                     （ステップ4のまま）
シフトを足す     名前 [▼] 日付 開始 終了 [足す]          （ステップ5のまま）
シフトの一覧     日付と時間と名前 | 外した・時間を変えた  （ステップ14で、期間ごと・状態つきに作り直す）

受付の期間      はじめ [____] おわり [____] しめきり [____] [期間をつくる]
しめきり        [____] [しめきりを変える]               （表示中の期間）
必要な人数      [月▼] は [2] 人 [曜日で決める]
               [日付____] は [3] 人 [この日だけ決める] [曜日の数に戻す]
シフトを削る    [1/5(火) 09:00〜17:00 さとう ▼]  [外す]
               開始 [__:__] 終了 [__:__] [時間を変える]
```
- 店長は、しめきりのあとも、足す・外す・時間を変えるができる。
- 「シフトを削る」の select は1つで、2つのボタンが同じ select を見る。入れるのは `status` が `"active"` の行だけ。
- ひもづけを外す・シフトを戻す・行ごと消す・期間を消す、の画面は道すじに入れない（「もっとやるなら」）。答えのアプリにも入れない。
- 全部の処理は、今の2回押し防止（答えのアプリの `guarded`）を通す。

### 8. 不足（マイナス）の計算
- 必要な人数は「1日に何人いるか」。0〜99。
  - ふだんは**曜日ごと**の数（`required_weekdays`）。決めていない曜日は1。
  - 店長が**その日だけ**の数を決めたら（`required_dates`）、そちらが勝つ。予約が入った日など。
- その期間の日ごとに:
  - `count` = その日に `active` のシフトがある**人の数**。同じ人が2回入っていても1人。
  - `required` = `requiredFor(required, date)`。
  - `diff = count - required`。マイナスなら不足。
- だれも入っていない日も出す。そこがいちばん足りない日だから。
- 計算はブラウザの中（`listDayBoard`）。メンバーがもう読める行だけを使う。新しく見えるものは無い。
- 学習者が書くのは、`day.shortText` を `textContent` に入れる所と、`if (day.short === true)` で赤のクラスを付ける所だけ。足りている日は `shortText` が `""` なので、0 や 1 は出ない。
- **割り切り:** 1日単位。時間は見ない。1時間のシフトも、1日のシフトも、1人と数える。昼だけ足りていても気づけない（確認したいこと3）。
- **時間帯を足すとき（入口）:** `time_bands` の表（名前・開始・終了）を足し、`required_weekdays`・`required_dates` に `band` の列を足して主キーに入れる。`requiredFor(required, date, band)`、`count` は「その時間帯と重なるシフトの人の数」。`listDayBoard` の行に `bands` を足し、`shortText` は「いちばん足りない時間帯」の数にする。行の形と学習者のループは変わらない。

### 9. 受付の期間としめきりの決め方と守らせ方
- 決め方: 店長が「店長」の区切りで、はじめ・おわり・しめきりを入れて期間を作る【C】。意味は「この期間のシフトは、しめきりの日の終わり（日本時間）まで入力できる」。しめきりはどの日でもよい（期間のはじめより後でも、過ぎた日でも）。2週間ほどを想定し、31日まで。ほかの期間と重ならない。
- しめきりは、あとで「しめきりを変える」で、のばす・早めることができる。期間のはじめ・おわりは変えない（消して作り直す。「もっとやるなら」）。
- しまう所: `shift_periods` に期間ごとに1行。書けるのは店長だけ（RLS）。
- 期間に入っていない日: スタッフは入力できない【C】。今日より前の日は、期間の中でもいつも入力できない。
- 守らせ方: shifts の insert と delete のポリシーが `can_change_shift` を呼ぶ。中で `entry_open` がサーバーの時計（日本時間）とくらべる。**端末の時計は信じない。**
- スタッフには update が無い。日付を動かせない。
- 店長は、期間としめきりにしばられない。しめきり後に削る・代わりに入れるため。期間の外の日にも入れられる。
- 画面の「しめきりました」や入力の欄を隠す所は、親切のため。時計がずれた端末では表示がずれることがあるが、書きこみはサーバーが断る。
- お試しモード: local-backend が `rules.js` の同じ決まりで断る。

### 10. guide.yaml のステップ案

16 ステップ。新しい9つ（6〜14）は、全部お試しモードで作って確かめられる。id の並び:

`skeleton`, `trial-setup`, `trial-unlock`, `add-staff`, `shift-list`, `roles`, `who-am-i`, `periods`, `my-shifts`, `everyone-board`, `cancel-mine`, `deadline`, `required`, `trim`, `supabase-login`, `publish`

今の決まりは守る（完成コードなし、ヒントのコードは2行まで、禁止の書き方なし）。1ステップに、新しい考えは1つ、部品は多くて4つ。

**ステップの番号の扱い（今ある文の直し）。** ステップは今後も Supabase の前に足す。だから、**Supabase と公開のステップを指す文は、番号でなく名前で書く**（「Supabase でログインする」のステップ）。直す所は次のとおり。これ以外、ステップ1〜5は id も部品も done_check も変えない。
- `guide.yaml` の `trial-setup`: 「ステップ6で使う名前」「ステップ6の Supabase の保存先」の2文（番号を名前に）。
- `guide.yaml` の `supabase-login`: 「ステップ6に入ります」「ステップ7でもう一度確かめます」「`app.js` の「ステップ6」のところ」を名前に。「ステップ2〜5で作った処理」→「ここまでのステップで作った処理」。
- `config.js` の1行目（「ステップ6まで」→「Supabase のステップまで」）。
- ひな形の `app.js`: 目印のコメントを 1〜16 に振り直す。store.js の import の行に、新しい部品の名前を全部入れておく（新しく始める人は、import を書きかえない）。
- `docs/shift-supabase-setup.md` の 9・10・23・79・98・225 行目と、`templates/shift-app-answer/README.md` の「7つのステップ」。どれも番号と数をやめて名前に。

**どのステップにも入れるヒントの決まり**
- 最初のヒントに、そのステップで使う部品の名前（2〜4個）を書く。「`import` の行に無ければ、`{ }` の中に足す」。もう始めていた学習者のためのもの。
- 条件は入れ子の `if` と、はっきりしたくらべ方で書く（`if (me.role === "manager")`、`if (person.claimed === false)`）。「飛ばす」と言わず「〜のときだけ足す」と言う。
- 部品の呼び方は、省かずに全部書く（`addMyShift(backend, periodId, { date: 日付, start: 開始, end: 終了 })`）。

**6. `roles`「店長とスタッフを切りかえる」** 考え: if と `hidden`
- 部品: `getMe`、`setTrialRole`。
- 作る: 3つの区切りと切りかえボタン（HTML もここで足す）。お試しの切りかえの行。役が店長のときだけ「店長」のボタンと区切りを見せる。`me.trial === false` なら切りかえの行を隠す。
- ヒント:
  - ステップ5までに作った部品を、`<section id="…">`（店長）でかこむ。**中の id は変えない。**
  - 切りかえたあとは、もう一度 `getMe` を呼び、「何を見せるか決める関数」を呼び直す。
  - 読みこみ直したとき、切りかえの欄を今の役に合わせるには `select.value = me.role;`（option の `value` と同じ文字）。
  - 自分で作る関数の名前は `on…`（`onClaim`、`onCut`）にする。`import` の行にある名前を、自分の変数や関数に付けると「has already been declared」で全部止まる。
  - `does not provide an export named …` と出たら、`import` の行の名前の打ちまちがい（道すじの前書きにも1文入れる）。
  - 前から作っている人へ: `app.js` の古いコメント「ステップ6」「ステップ7」は、今の「Supabase でログインする」「公開する」のこと。新しいステップは、その上に書く。
  - 「お試しの役は練習用です。本番では、サーバーが役を決めます」。
- done_check: 「スタッフ」にして「切りかえる」を押すと、「店長」のボタンも、店長の区切りの中身（名前を足す欄）も見えなくなる。「店長」に戻すと出る。読みこみ直しても、えらんだ役のままで、切りかえの欄もその役になっている。店長に戻すと、ステップ5の表が前と同じに動く。

**7. `who-am-i`「自分の名前をえらぶ」** 考え: 条件に合うものだけ select に入れる
- 部品: `listStaffNames`、`claimStaff`。
- 作る: 「わたし」の中の、名前をえらぶ欄。`me.staffId === null` のときだけ見せる。ステップ4の option のループを使い、`person.claimed === false` のときだけ足す。
- ヒント: お試しは端末が1つなので、「ほかの人がえらんだ名前」は出ない。役を切りかえるたびに、えらび直しになる。
- done_check: 名前を1人も足さずにスタッフに切りかえると、「店長に名前を足してもらってください」と出る。店長で名前を2人足してスタッフに切りかえると、名前をえらぶ欄が出る。えらぶと欄が消える。読みこみ直しても、えらぶ欄は出ない。

**8. `periods`「店長: 受付の期間をつくる・えらぶ」** 考え: select でえらんだものを変数に持つ
- 部品: `addPeriod`、`listPeriods`。
- 作る: 店長の「受付の期間」の欄（はじめ・おわり・しめきり + ボタン）。区切りの上の、期間の select と「表示する」ボタン。えらんだ期間の id を変数 `periodId` に持つ。期間が無いとき「受付の期間は、まだありません（店長がつくります）」。
- ヒント: select は、ひらいたときと期間を作ったあとに作り直す。最初の option（まだ終わっていない、いちばん早い期間）が、はじめからえらばれている。
- done_check: 店長で、あしたから14日間、しめきり あした、の期間を作ると、select に「（月/日）〜（月/日） しめきり（月/日）」と出る。重なる期間を作ると、メッセージが出て足されない。32日の期間も、メッセージが出る。読みこみ直しても、期間は残る。

**9. `my-shifts`「自分のシフトを入れる・自分の分だけ見る」** 考え: for と `createElement`
- 部品: `addMyShift`、`listMyShifts`。
- 作る: 入力の欄（時間は `step="1800"`）と、自分の一覧（`<ul>`。`label` のあとに `note`）。空のとき「この期間は、まだ入っていません」。
- ヒント: 24時までのシフトは、終了を `00:00` にする（部品が `24:00` に直す）。ステップ5の時間の欄にも `step="1800"` を付けてよい（付けなくても部品が断る）。
- done_check: スタッフで、**表示している期間の日**を2つ（おそい日を先に）入れると、早い順で出る。終了を開始より前にすると、メッセージが出て足されない。09:15 を入れると、メッセージが出る。期間の外の日付を入れると、メッセージが出る。役を切りかえて別の名前をえらぶと、さっきの人のシフトは出ない。

**10. `everyone-board`「みんなのシフトと、足りない人数」** 考え: 値を見て、出し方を変える
- 部品: `listDayBoard`。
- 作る: 3列の表。不足の欄に `day.shortText` を入れる。`day.short === true` のときだけ赤にする。
- ヒント: day8 で HTML に書いた `class="…"` は、JavaScript では `要素.className = "short";` と書く。`style.css` に `.short` の色を足す（新しく教えるのは、この1つだけ）。
- done_check: 期間の全部の日が出る。だれも入っていない日に「-1」が赤で出る。自分が入れた日は、名前と時間が出て、不足の欄は空（0 も出ない）。期間を変えると表が変わる。
- **ここまでで、要望1・3・4が見える。時間が足りなければ、いったんここで区切れる。**

**11. `cancel-mine`「自分のシフトを取り消す」** 考え: select とボタン
- 部品: `cancelMyShift`（一覧は `listMyShifts` のまま）。
- 作る: 取り消しの select（`shift.canCancel === true` の行だけ足す）とボタン。
- done_check: 取り消すと、その行だけ「わたし」と「みんな」から消える。取り消せるシフトが無いときに押すと、メッセージが出る。

**12. `deadline`「しめきりで、入力の欄を隠す」** 考え: 部品の答えで、欄を見せる・隠す
- 部品: `getEntryStatus`、`setPeriodDeadline`。
- 作る: 「わたし」にしめきりの文（`status.text`）。`status.open === false` なら、入力の欄を `hidden` にする。店長の「しめきりを変える」の欄（表示中の期間に付く）。
- ヒント:「隠すのは親切のため。部品のほうでも断ります」。
- done_check: 店長で、1つめの期間のあとに、しめきりが**きのう**の期間をもう1つ作る。スタッフに切りかえて名前をえらび、その期間を表示すると、入力の欄が消えて「しめきりました」と出る。1つめの期間は入れられる。店長に戻すと、しめきりのあとも足せる。しめきりを先の日に変えると、スタッフはまた入れられる。

**13. `required`「店長: 必要な人数を、曜日と日で決める」** 考え: 同じ形の欄を2つ作る（入力 + ボタン + 部品）
- 部品: `setWeekdayRequired`、`setDayRequired`、`clearDayRequired`。
- 作る: 曜日の select（option の文字は 日〜土）と人数とボタン。日付と人数と「この日だけ決める」「曜日の数に戻す」。
- ヒント: 人数は、入力欄の `.value` をそのまま渡してよい。曜日も select の `.value` をそのまま渡す。
- done_check: ある曜日を2にすると、その曜日の1人の日が「-1」、だれもいない日が「-2」になる。ほかの曜日は変わらない。1日だけ3にすると、その日だけ変わる。「曜日の数に戻す」で戻る。**さいごに曜日を1に戻す。**

**14. `trim`「店長がシフトを削る（外す・時間を変える）」** 考え: 1つの select を、2つのボタンで使う
- 部品: `listAllShifts`、`cutShift`、`changeShiftTime`。
- 作る: 店長の一覧を `listAllShifts(backend, key, periodId)` で作り直す（表示中の期間だけ。`label` のあとに `note`）。「シフトを削る」の select（`"active"` の行だけ足す）と「外す」ボタン。開始・終了の欄と「時間を変える」ボタン。
- done_check: 1人が1つだけ入っている日を用意する。店長で外すと、「みんな」からその人が消えて不足が1つ増え、店長の一覧のその行に「外した」と出る。スタッフに切りかえて**同じ名前をえらび直す**と、「わたし」に「店長が外しました」と出る。同じ日にもう一度入れようとすると、メッセージが出て足されない。店長に戻り、別のシフト 09:00〜17:00 を 09:00〜13:00 に変えると、「みんな」の時間が変わる。スタッフの「わたし」に「店長が時間を変えました」と出て、取り消しの select には出ない。
- 「もっとやるなら」: `restoreShift`（戻す）、`deleteShift`（行ごと消す）、`releaseStaff`（名前のひもづけを外す）、`deletePeriod`（期間を消す）のボタン。

**15. `supabase-login`**（今の内容に足す。番号の直しは上）
- ヒント: 同じ画面が、本物のアカウントで動く。役はサーバーが決める。お試しの切りかえの行は出ない。「データベースの準備が古いです」と出たら Yuki に知らせる。お試しで作った期間は、本番には無い。店長が作り直す。
- done_check に足す（**メンターと一緒に**、2つめのアカウントで）: スタッフのアカウントで入ると、「店長」のボタンは見えず、「わたし」に名前をえらぶ欄が出る。

**16. `publish`**（今の内容に足す）
- done_check に足す（**メンターと一緒に**）: 店長とスタッフの2つのアカウントで確かめる。スタッフのスマホで「わたし」と「みんな」が見える。**だれも入れていない先の期間**（3か月先など）を作り、しめきりをきのうにする → スタッフはその期間に入れられない → 期間を消すか、しめきりを先に戻す。本物の期間では試さない。

関係するレッスン: day6-loop、day7（select）、day8（class）、day9-if、day10-array、day11-object、day12-function、day13-dom、day14-event、day18-async。

答えのアプリ（`templates/shift-app-answer/`）:
- 新しい処理 `onTrialRole`・`onClaim`・`onAddPeriod`・`onShowPeriod`・`onMyShift`・`onCancel`・`onDeadline`・`onWeekdayRequired`・`onDayRequired`・`onClearDayRequired`・`onCut`・`onChangeTime` を、全部 `guarded` に通す。import した名前と同じ名前の変数・関数は作らない。
- `getMe` は、シフトの画面をひらく所（`openMain`。合言葉のあとで、職場がある時）で呼ぶ。
- 入力の欄の出し入れは `hidden`。`setBusy(false)` が全部のボタンを押せるように戻しても、こわれない。

### 11. もう始めている学習者のプロジェクト（「部品を新しくする」）

プロジェクトのファイルは、作ったときの写し（`src/lib/project/templates.ts`）。道すじ（`guide.yaml`）は写しでなく、いつも最新が出る。だから、始めていた人は「道すじは16ステップ、`lib/` は古い」というずれを持つ。

- 開発の画面に**「部品を新しくする」ボタン**を足す（`src/app/development/project/actions.ts` に処理を1つ）。プロジェクトの `lib/*` のどれかがひな形とちがう、または `lib/rules.js` が無いときだけ出す。
- 押すと、**`lib/*` だけ**をひな形の中身に入れかえる（`lib/rules.js` を足す）。`app.js`・`index.html`・`style.css`・`config.js` には**ぜったい触らない**。何度押しても同じ結果。勝手には走らせない（学習者が押す）。
- 古い `app.js` は、新しい `lib/` でそのまま動く（ステップ1〜5の部品は、名前も引数も同じ。ただし30分きざみでない時間は断られる）。新しい部品の名前は、各ステップの最初のヒントに従って、学習者が import の行に足す。
- 古い `lib/` のまま新しいステップに入ると、「does not provide an export named」が出る。`roles` のヒントに「先に『部品を新しくする』を押す」と書く。
- 始めているプロジェクトがあるかは分からない（確認したいこと5）。無くても害はない。

### 12. メンター手順書（docs/shift-supabase-setup.md）の変更点
- ステップの番号で書いた所を、名前に直す（§10）。
- **必ず守ることに上げる: 「ログインのメールに名前を入れない」。** 上げる前に、今あるアカウントのメールを見直す。
- 「3. SQL を流す」: 新しく入れるなら schema.sql だけ、と書く。
- 新しい節「古い形から上げる」: upgrade-002 を貼って流す。止まったときの直し方（メッセージの SQL で行を見つける。30分きざみでない時間は店長と決めて直す。23:59 は 24:00。日をまたぐ行は2行に分けるか 24:00 に）。2回流してもよいこと。上げる日は、新しいアプリの公開と同じ日。**その日に、店長の前で全員が自分の名前をえらぶ**（先取りを防ぐ）。店長は最初の受付の期間を作る。職場に伝える文（「最初に自分の名前を1回えらんでください」「スタッフは自分の分だけ、受付の期間の中に入れられます」「時間は30分きざみ。24時までは終了に 00:00」）。
- 「4. RLS が効いているか確かめる」: 新しい表5つ（`staff_links`・`claim_blocks`・`shift_periods`・`required_weekdays`・`required_dates`）も RLS が有効か見る。
- 「7. 職場の人を足す」: 店長がアプリで名前を足す → 本人が最初のログインで自分の名前をえらぶ、の順を足す。
- 「8. 動くか確かめる」: 本物の SQL を確かめるのはここだけ。2つを足す。
  - **確かめの SQL**（`templates/shift-privacy/verify-002.sql`。新しい）。Yuki が SQL Editor で流す。`begin; set local role authenticated; set local request.jwt.claims …` で店長・スタッフ・別の職場の人になりかわり、下の項目を確かめて `rollback`。合わなければ例外で知らせる。
  - **2アカウントでの手の確かめ**。スタッフのアカウントで: (1) 他人の staff_id で足せない、(2) しめきり後の期間に足せない、(3) 期間の外の日に足せない、(4) きのうの日付に足せない、(5) 外された日・時間を変えられた日に足せない、(6) 店長が時間を変えた行を取り消せない、(7) 他人のシフトを消せない、(8) `staff_links` を読めない、(9) シフトを update できない（日付・時間を動かせない）、(10) 他人の `cut` の行が出ない、(11) `staff`・`shift_periods`・`required_weekdays`・`required_dates` に書けない、(12) `release_staff` を呼べない、(13) `rpc/day_locked` を他人の id で呼んでも分からない、(14) 09:15 のシフトを足せない、(15) 別の職場のアカウントからは何も見えない。
- 「9. 困ったとき」: 名前をまちがえてえらんだ → Yuki が SQL Editor で `delete from staff_links where staff_id = '<id>';`（SQL Editor には `auth.uid()` が無いので、`release_staff` は呼べない。アプリに画面を作っていれば、店長が外す）。外された人にもう一度えらばせたい → `delete from claim_blocks where …`。期間をまちがえて作った → 消して作り直す（シフトは残る）。人が辞めたとき → メンバーから外す（ひもづけは一緒に消える）・合言葉を変える、の2つ。
- 「10. このあと学習者が作るところ」: 新しいステップに合わせる。
- プライバシーの設計書（2026-12-04）の「限界」に追記する: 平文で増えるもの。DB を見られる人は、ログインのメールと、名前の行・シフトの日時を結びつけられること。メールに名前が入っていれば、名前を復号しなくても名前とシフトがつながること。同じ職場のスタッフには、対応もアカウント id も見えないこと。

### 13. テスト方針

**unit**
- `rules.js`: 表の形のテスト。役 × 自分か他人か × 期間の中・外 × しめきりの前後 × 過去の日 × 外された日・時間を変えられた日 × 同じシフト・4つめ × 取り消すときの `edited`。理由の順（§5 の表）。日本時間の日付の変わり目。`isTimeOk`（00・30 は通す、15・59 は断る、`24:00` は終了だけ）。`requiredFor`（曜日の数、日の上書きが勝つ、行が無い曜日は1）。`daysBetween`（月・年をまたぐ）。
- `store.js`（memory-backend で）: 新しい関数の戻り値の形、並び順（`listPeriods` の順もふくむ）、`count` は人の数（時間が重なる2行でも1人、`who` は2回）、空の日も出る、外した行を数えない、時間を変えた行は新しい時間で出る、`note` の3通り、`open` と `text` の3通り × 役、名前なしの `listMyShifts` が `[]`、店長の足し直しが `cut` を戻す、終了 `00:00` → `24:00`、期間の31日と重なり、同じ名前の `addStaff`、人数と曜日の select の文字、空の id、`key` のまちがい、メッセージの文。
- `local-backend.js`: 前の形のデータ（重なった行、30分きざみでない行、終了が開始より前の行もふくむ）を読める。`replaceAll` で `extra` が消えない。`setTrialRole` はどちらの役でも名前が外れる。`setShiftTime` が `edited` を立てる。
- `supabase-backend.js`: `putShift` が insert になったこと（今の upsert のテストを直す）。0行のとき投げる（`setShiftTime` もふくむ）。`error.code` での 42501・23505・23P01・23514・PGRST202 の言いかえ。職場が null のときの `getMe`。`listShifts` の範囲と、1000 行をこえる読みつぎ。
- schema: `schema.sql` と upgrade-002 が、同じ表・関数・ポリシー・検査の名前を持つ。**どの表にも `enable row level security` がある。** 新しい表に revoke がある。新しい関数に `search_path = ''` と revoke がある。自由な文字の新しい列が無い。時間の検査が30分きざみ。`shifts_guard` が `edited` を立て、日付と人を変えさせない。期間の除外（exclude）がある。**upgrade が、版1の7つのポリシー名（`staff_insert`・`staff_update`・`staff_delete`・`shifts_select`・`shifts_insert`・`shifts_update`・`shifts_delete`）を残さない**（全部落とすループがある）。**2回流せる**: `if not exists`・`or replace`・直前の `drop … if exists` の無い create / add が無い。
- `templates.test.ts`: `LIB_FILES` に `rules.js`（memory-backend は入れない）。ステップ数の上限を 17 に。id の並びを上の16個に。`guarded` を通す処理の一覧。答えのアプリが新しい部品を呼んでいること。**答えのアプリが、import した名前と同じ名前を宣言していないこと。** 道すじの本文に `&&`・`||`・`continue` が無いこと。**ステップ1〜5の固定**: `goal`・`hints`・`parts`・`done_check` を fixture（`tests/fixtures/`）にしまってくらべる。fixture は、§10 の2文を直したあとの形。
- 「部品を新しくする」: `lib/*` だけが変わる。ほかの4つのファイルは1字も変わらない。2回押しても同じ。

**fake-supabase の拡張**（`tests/helpers/fake-supabase.mjs`）
- 新しい列・表5つ・上のポリシー・`shifts_guard`・一意の決まり・期間の重なりの除外・時間の検査・RPC 4つ・助けの関数の「呼んだ人の確かめ」・えらび直しの止め。
- 外から変えられる時計（しめきりのテスト用）。
- delete / update が、変わった行を返す。断ったときは0行。`gte` / `lte`。エラーに `code` を持たせる。
- **同じ表のテスト**: 権限のケース表を、memory-backend（rules.js）と fake-supabase の両方に流し、**通す・断る**が同じことを確かめる。決まりを2か所に書くので、ずれを見つけるため。
- fake は本物の SQL の証明にはならない。本物は、手順書の確かめの SQL と、2アカウントの手の確かめで見る。

**ブラウザ**
- `project-template.spec.ts`: 答えのアプリで、お試しの流れを通す。役の切りかえ → 名前をえらぶ → 期間を作る → 入れる → 全体表の `-1` → しめきりで欄が消える（ほかのボタンを押したあとも消えたまま）→ 曜日の人数で `-2` → 外す → 「店長が外しました」→ 時間を変える → 「店長が時間を変えました」。390px で横スクロールなし。読みこみ直しても役が残る。
- `shift-supabase-flow.spec.ts`: 店長とスタッフの2アカウント。スタッフはスタッフを足せない（今のテストを直す）。名前をえらぶ。期間が無いと入れられない。自分の分だけ足せる。しめきりのあと断られる。店長は外せる・時間を変えられる。古い DB のときのメッセージ。

### 14. ビルダーに任せること
- SQL の細かい書き方、関数の中身、upgrade の先の調べの文、確かめの SQL の書き方（§3・§4 の決まりの中で）。
- `rules.js` の中の関数の分け方（上の名前と戻り値は守る）。
- 画面の文言の細かい所、色、CSS、「部品を新しくする」ボタンの置き場所。
- 新しい要素の id の名前（ステップ5までの id は変えない）。
- ヒントの文（道すじのテストの決まりと、§10 のヒントの決まりの中で）。
- 実装の順（おすすめ）: rules.js と memory-backend → store.js → local-backend → schema と upgrade と確かめの SQL → fake-supabase → supabase-backend → 答えのアプリ → guide.yaml → 「部品を新しくする」→ 手順書。

## 私（設計者）が決めたこと一覧

オーナーがまだ見ていない決定。全部【C】。26 からは、設計の見直し（レビュー）で足したもの。57 からは、店長の答えを入れるときに足したもの（店長の答えそのものは上の「店長の答え」）。

| # | 決めたこと | 理由 |
|---|---|---|
| 1 | 土台は A 案（最小）。B と C から直しを移す | 合計点が最高。要望を少ない部品で満たす |
| 2 | 希望と確定は同じ行。承認の手順は作らない | 要望は「入れる・削る・しめきり」だけ。あとで状態を足せる |
| 3 | 店長が外す = 状態を `cut` にする（消さない） | 本人に伝わる。あとから「外した」と「入れていない」を見分けられる |
| 4 | 外された日は、スタッフが入れ直せない | 削ったのに戻される、を防ぐ。店長は戻せる |
| 5 | スタッフの取り消しは、行を消す（しめきり前だけ） | 取り消しの記録は要望に無い。行が少なくて済む |
| 6 | 時間は自由（開始・終了。30分きざみ）。時間帯の表は作らない | 要望1が「日付と時間をえらぶ」。ステップ5の形のまま |
| 7 | 不足は1日単位 | 学習者が1重のループで書ける。時間帯は入口だけ用意（確認したいこと3） |
| 8 | （57〜59 に置きかえ。前は「しめきりは月ごと」） | 店長の答え4 |
| 9 | （58 に置きかえ。前は「しめきりの無い月は入力できる」） | 店長の答え4 |
| 10 | 店長は、期間としめきりにしばられない | しめきり後に、削る・代わりに入れるため |
| 11 | ひもづけは、本人が自分の名前をえらぶ。店長が外せる | 店長には、どのアカウントがだれか見えない（確認したいこと1） |
| 12 | ひもづけは別の表 `staff_links`。ポリシーなし、revoke、関数だけ | スタッフに対応を見せない。RLS だけにたよらない |
| 13 | スタッフは、他人が外されたことを読めない（select でも関数でも） | 要らない情報を出さない |
| 14 | 期間と必要な人数は、店長だけが書ける表（RPC にしない） | 項目が増えても、関数の引数を変えずに済む |
| 15 | 時間の列に形の検査。更新は開始・終了・状態だけ（トリガー） | 平文の名前を書ける抜け道をふさぐ。日付と人は動かさない |
| 16 | 版の番号は `get_me` が返す。版の表は作らない | 表を1つ減らす |
| 17 | upgrade は、重なった行・形の合わない時間・終了が開始以前の行があれば止まる。消さない | 手で流す SQL が、だまってデータを消してはいけない |
| 18 | 行の操作は「select とボタン」。期間も select と「表示する」 | 行ごとのボタン、`change`、`type="month"` はレッスンに無い |
| 19 | 全体表の行に、できあがった文（`who`・`label`・`shortText`・`note`）を入れる | 入れ子のループも、数の出し分けも書かせない |
| 20 | 新しく教えるのは `className` の1つだけ（`step="1800"` は HTML の属性を1つ足すだけ） | 赤い数字に必要。ヒントで1行説明する |
| 21 | お試しは店長で始まり、その場で役を切りかえる | ステップ1〜5がそのまま。新しいステップが全部プレビューでできる |
| 22 | ステップ1〜5 は、番号を名前に直す2文のほか変えない。ステップ10のあとで区切れる | 作り直しをさせない（確認したいこと6・7） |
| 23 | `putShift` は足すだけにする | スタッフに update を持たせないため |
| 24 | 日本時間に固定（`Asia/Tokyo`） | 日本のバイト先むけ。1か所にまとめた |
| 25 | 同じ人が同じ日に2回入れるのは許す。時間が重なってもよい。1日4つまで | 朝と夜に分けて入る人がいる。人数は1人と数える。時間は見ない |
| 26 | Supabase・公開のステップは、番号でなく名前で指す | これからもステップを前に足す。足すたびに文を直さなくて済む |
| 27 | 始めている人には「部品を新しくする」ボタン。`lib/*` だけ入れかえる | 学習者の書いたファイルに触らない。何度押しても安全 |
| 28 | ひな形の import の行に新しい名前を全部入れる。各ステップの最初のヒントにも名前を書く | 新しい人は import を触らない。始めていた人は少しずつ足せる |
| 29 | 期間の部品の名前は `listPeriods`・`addPeriod` など。自分の変数は `periodId`、関数は `on…` | 学習者がえらびそうな名前とぶつけない |
| 30 | ポリシー専用の関数は `private` スキーマ。そのうえ、中で呼んだ人を確かめる | `/rpc` から他人が外されたかを調べられないように。二重に守る |
| 31 | `release_staff` は RPC のまま。断るのは例外。「0行なら投げる」は `deleteShift`・`setShiftStatus`・`setShiftTime` だけ | `staff_links` にポリシーが無いので、表の delete にはできない |
| 32 | `claim_staff`・`release_staff` は、staff の行から職場を引く。無いときとメンバーでないときは同じ文 | 別の職場の店長が外せない。id があるかを調べられない |
| 33 | 外されたアカウントは、同じ名前をえらび直せない（`claim_blocks`） | 先取りした人が、外されてもすぐ取り直す、を止める |
| 34 | 足すときの決まりは `canAddShift`。断る理由の順を1つに決めた | 「店長が手を入れた日」は足すときだけの決まり。SQL と rules.js を同じ表でくらべられる |
| 35 | store.js が先に断るのは、時計に関係ないものだけ。今日としめきりはサーバーが決める。同じ表のテストは通す・断るだけくらべる | 端末の時計が進んでいても、まちがって断らない |
| 36 | upgrade のまちがった時間の行は、止めて直してもらう。24時までは終了 `00:00` → `24:00` | 勝手に直さない。`type="time"` は 24:00 を入れられない。日をまたぐシフトは今回やらない（確認したいこと4） |
| 37 | 名前をえらぶ欄は「わたし」の中。`staffId` が null なら、役に関係なく出す | 店長もえらべる。学習者の if が1つで済む（`&&` が要らない） |
| 38 | `open` は役と期間で決める。文は3通り | 店長の「わたし」が閉じない。終わった期間に「しめきりました」と出ない |
| 39 | しめきり後は、入力の欄を `hidden` にする（`disabled` を使わない） | 2回押し防止が `disabled` を元に戻すので、ぶつかる |
| 40 | お試し: 役を切りかえると、どちらでも名前が外れる。古い行は検査しない。`options.now` は関数。memory-backend はテスト専用 | 端末1つのお試しの動きを、1通りに決める |
| 41 | 店長が、外した行と同じシフトを足すと、戻す。行ごと消すのは「もっとやるなら」 | 見えない行のせいで「もう入っています」と出るのを防ぐ |
| 42 | `listShifts()` は引数なしなら全部（読みつぐ）。店長の一覧は `trim` のステップで期間ごと・状態つきに作り直す | ステップ5がそのまま動く。外した行が、ふつうの行に見えない |
| 43 | upgrade は、ポリシーを名前に関係なく全部落として作り直し、最後に自分で確かめて、ちがえば取り消す | 古いポリシーが1つ残ると、新しい決まりが黙って無効になる |
| 44 | 制約は drop if exists → add。トリガーも同じ。表の権限は grant / revoke をはっきり書く | 2回流せる。Supabase の既定にたよらない |
| 45 | `getMe` は、シフトの画面をひらく所で呼ぶ。職場が無いときは店長として返す。`unwrap` は `error.code` を見る | 店長の最初のログインで落ちない |
| 46 | `addStaff` は、同じ名前を断る | 名前をえらぶ欄で見分けられない。サーバーは暗号文をくらべられない |
| 47 | ひもづけを外す・戻す・行ごと消す・期間を消すの画面は、道すじにも答えのアプリにも入れない | 道すじを長くしない。部品と手順書の SQL はある |
| 48 | しめきりはどの日付でもよい。表示中の期間に付く。文は月/日。変えるのは別の部品 `setPeriodDeadline` | のばす・早めるができる。試すときに過ぎた日を入れられる |
| 49 | `addMyShift` は期間を受け取り、ほかの日付を断る | 入れたのに一覧に出ない、を無くす |
| 50 | 人数と曜日は、入力欄・select の文字をそのまま受ける。部品の呼び方は省かずに書く | `Number()` や `{ 名前 }` の省いた書き方で、つまずかせない |
| 51 | `members_select` を「自分の行、または店長」にせばめる | スタッフに、ほかの人のアカウント id を見せない |
| 52 | （「1年より先は不可」はやめた） | 期間の中だけ入れられるので、上の端は期間が決める |
| 53 | `staff_links` は `workspace_members` を参照する（cascade） | メンバーから外すと、名前が空く。手作業にたよらない |
| 54 | 本物の SQL は、確かめの SQL（なりかわり）と、手の15項目で見る | fake は本物の証明にならない |
| 55 | `templates/shift-privacy` の demo は最小の直し。README の表は新しくする | 元の置き場を、うそのない状態にしておく |
| 56 | 確認したいことは、全部おすすめの既定で作り始める。どれも1か所（`claim_staff`・`my_staff_id`・`requiredFor`・`shifts_time_order`）で変えられるようにしてある | 答えを待たずに作れる。あとの答えで作り直しにならない |
| 57 | 受付の期間は、店長が「はじめ・おわり・しめきり」で作る。31日まで。重ならない（exclude） | 2週間ずつ出す、に合う。1日は1つの期間にしか入らないので、決まりが単純 |
| 58 | 期間に入っていない日は、スタッフは入れられない | 店長が「集める」と決めた日だけ開く。決め忘れても、勝手に開かない |
| 59 | 期間の切りかえは select と「表示する」。順は「まだ終わっていない期間を早い順」が先 | 最初の option が、いま入れるべき期間になる |
| 60 | 時間を変えるのは店長だけ。行を書きかえ `edited` を立てる。前の時間は残さない。のばすのも許す | 履歴を持たない単純さ。店長は信じる |
| 61 | 店長が手を入れた日（外した・時間を変えた）は、スタッフが足せない。変えられた行は取り消せない | 店長の決定を、スタッフが入れ直し・取り消しで戻せないように |
| 62 | 時間を変えたことは、同じ職場のメンバーが API で読める（画面には出さない） | 列ごとの権限は無料枠の RLS でむずかしい。名前は暗号文のまま |
| 63 | 必要な人数は2つの表（曜日・日）。行が無い曜日は1。日が勝つ | 店長の答え2のまま。時間帯は `band` の列を足すだけで入る |
| 64 | 30分きざみは、`step="1800"`・store.js・rules.js・SQL の検査の4か所。終了だけ `24:00` | 手で打った 09:15 も断る。サーバーが最後の門 |
| 65 | 削るのは1つの select と2つのボタン（外す・時間を変える）で、1ステップ | 同じ形。ステップを増やしすぎない |

受け入れた弱み:
- **名前の先取り。** 他人の名前を先にえらんだスタッフは、サーバーから見てその人になる。その人の名前でシフトを足せる。その人のこれからのシフトを（しめきり前なら）消せる。その人が外された行を読める。店長には、どのアカウントがしたか分からない。へらす手: 本人がえらべなくて気づく → 店長（Yuki）が外す → 外された人は取り直せない。上げた日は、店長の前で全員がえらぶ。メンバーは招待された同僚だけ。**これで足りるかは、オーナーが決める（確認したいこと1）。**
- アカウントと名前の対応が、平文で DB に入る（確認したいこと2）。
- 本番では、日付・期間・しめきりで断られたときの文が1つにまとまる（どれで断られたかは出ない）。
- 短いシフトでも1人と数える。不足の数字は目安（確認したいこと3）。
- 店長が時間を変える前の時間は残らない。だれかが時間を変えられたことは、同じ職場のメンバーが API で読める。
- 決まりが SQL と `rules.js` の2か所にある。同じ表のテストでずれを見つける。
- 道すじが長い（7 → 16）。

## オーナーに確認したいこと

どれも「既定」で作り始められる。答えがちがっても、変える所は1か所。大事な順。

1. **名前のひもづけ方と、先取り。** 既定: 本人が一覧から自分の名前をえらぶ。上げた日・最初の日は、店長の前で全員がえらぶ。外された人は取り直せない。残る弱み: 同僚が先に他人の名前をえらぶと、その人として足す・消すができる（上の「受け入れた弱み」）。別の案 A: **店長がみとめるまで使えない**（「さとう をえらんだ人がいます [みとめる] [外す]」。`staff_links` に列を1つ、`my_staff_id` を1行、ステップを1つ足す）。同僚どうしを信じきれない職場なら、こちらをおすすめする。別の案 B: 店長が合い札（短いコード）を手渡しする。
2. **アカウントと名前の結びつきを、DB に平文で置いてよいか。** 既定: 置く（「自分の分だけ足せる」には避けられない）。そのかわり、(a) プライバシーの設計書の「限界」に書く、(b)「メールに名前を入れない」を必ず守ることにし、上げる前に今のメールを見直す、(c) `staff_links` はポリシーなし + revoke。別の案: ひもづけを作らない（スタッフは他人の分も足せる、今の形のまま。要望2の守りが弱くなる）。
3. **必要な人数は、時間帯（昼・夜など）でも変わるか。** 既定: 1日に何人（曜日ごと + その日だけ）。時間は見ない。変わるなら、時間帯の表と `band` の列を足す（§8 の入口。学習者のループは変わらない）。そのときは「時間帯の区切り（例: 昼 11:00〜15:00、夜 17:00〜22:00）」も教えてほしい。
4. **日をまたぐシフト（22:00〜翌5:00 など）があるか。** 既定: 無いものとして作る。24時までは、終了に `00:00`（`24:00` として持つ）。あるなら、あとの要望として足す。
5. **もう動いているものがあるか。** (a) 古い形の DB、(b) ステップの途中の学習者のプロジェクト。既定: どちらも「あるかもしれない」として作る（upgrade-002 と「部品を新しくする」）。上げるのは、Yuki が学習者と一緒に、新しいアプリの公開と同じ日。その日に職場へ伝える。古い DB に30分きざみでない時間があれば、上げる前に店長と直す。
6. **ステップ1〜5の文を、2文だけ直してよいか。** 既定: 直す（「ステップ6」→「Supabase でログインする」のステップ）。直さないと、初心者が「ステップ6」を見てちがう所へ行く。別の案: 番号だけ 6 → 15 に直す（次にステップを足すと、また直す）。
7. **新しいステップを9つ（全部で 16）にしてよいか。** 既定: する（期間 / 入れて見る / 取り消す / しめきり / 必要な人数 を分ける）。1ステップが小さくなる。別の案: 期間としめきり、入れると取り消す、をまとめて 14 ステップ（1ステップの部品が4〜5つになる）。
8. **削られた人への見せ方。** 既定: 本人の画面に「店長が外しました」「店長が時間を変えました」と出す。ほかの人の画面には出さない。別の案: 何も出さずに消える・変わる。

## 今後の拡張

要望が増えたときの入れ方。

- **schema:** `upgrade-003-….sql` のように番号つきのファイルを1つ足す（決まりは §4 と同じ: 先に調べる、2回流せる、ポリシーは落として作り直す、最後に自分で確かめる）。schema.sql は同じ最後の形に直す。`get_me` の `schema_version` を上げる。
- **決まり:** `rules.js` の関数1つと、SQL の助けの関数1つを変える。画面とポリシーの数は変えない。同じ表のテストにケースを足す。
- **設定:** 職場ごとの設定がいるようになったら、`workspace_settings`（職場に1行）を足す。`workspaces` と合言葉の変更（`rotate_workspace`）には触らない。
- **必要な人数を時間帯ごとに:** §8 の入口のとおり。`requiredFor` と `listDayBoard` の中を変える。行の形は残す。学習者のループは動いたまま。
- **状態を増やす**（確定・交代の申し出など）: `status` の検査に値を足し、部品を1つ足す。前の行はそのまま有効。
- **時間を変えた記録・日をまたぐ:** 記録は `shift_changes` の表を足し、`shifts_guard` で前の時間を書き残す。日をまたぐのは `shifts_time_order` を変え、終了の日を持つ。
- **期間を動かす:** `setPeriodRange` を足す。除外（exclude）がそのまま重なりを止める。
- **名前をみとめる・合い札:** `staff_links` に列を足し、`my_staff_id` と `claim_staff` を変える。ほかの関数とポリシーはそのまま。
- **新しい画面:** `list…` の部品を1つ足し、道すじに1ステップ足す（「Supabase でログインする」の前）。番号で指す文が無いので、前のステップは変えない。始めている人には「部品を新しくする」で届く。
- **バックエンドの約束:** メソッドを足すだけ。名前と戻り値の形は変えない（項目は足してよい）。local・memory・supabase・fake を同じ変更で直す。
- **守り方の決まり（ずっと守る）:** 自由な文字（メモ、交代のメッセージなど）は、必ず `*_enc` の列にし、`like 'v1.%'` の検査を付け、store.js で暗号化する。平文でよいのは、日付・時間・数・状態の値だけ。新しい表には必ず RLS を有効にし、権限をはっきり書く。ポリシー専用の関数は `private` に置き、中で呼んだ人を確かめる。
