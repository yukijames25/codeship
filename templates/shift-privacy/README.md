# シフト表（名前を暗号化する形）のひな形

Yuki さん向けの説明書です。学習者に渡す前に、ここを読んで確かめてください。

## 何を守るか

- 名前は、職場の人のブラウザで暗号化（AES-GCM）してから保存します。DB やサーバーには暗号文だけが入ります。
- 鍵は職場の合言葉から作ります（PBKDF2）。合言葉と鍵は、サーバーに一度も送りません。
- 不正アクセスで DB の中身が漏れても、合言葉が十分に長ければ、名前はすぐには読めません（下の「限界」を読んでください）。
- Supabase の RLS（自分の職場の行しか読めない）は、外の人を締め出すためのものです。漏れたときの備えは暗号化が受け持ちます。

## 限界（学習者と職場に伝える）

- 職場の人の端末やアカウントが乗っ取られたら、名前は見える。どの方式でも防げない。
- 合言葉を忘れると、名前を戻せない。人が入れかわるときに合言葉を変えて暗号化し直す手順が要る。
- DB の中身が漏れると、攻撃者は手元で合言葉を何度でも当てずっぽうに試せます（確認用の文字列や名前の暗号文を使う）。**名前を守るのは、合言葉の長さです。** 12 文字以上にし、関係のない単語を 4 つ以上つなげるのをおすすめします（例: 辞書にある言葉を、つながりなく並べる）。誕生日や店の名前は避けます。
- Supabase Auth は、職場の人のメールアドレスを `auth.users` に**そのまま**（暗号化せずに）持ちます。メールには本名が入りがちなので、DB が漏れるとそこから名前がわかります。ログイン用のメールは、名前の入っていないものにします。
- ホスティングや JS ファイルが書きかえられる（改ざん）と、打ちこんだ合言葉を盗まれます。「漏れる」と「改ざんされる」はちがいます。暗号化が守るのは前者だけです。デプロイ先とその権限を信頼できることが前提です。
- 暗号文は、行の id とは結びついていません。DB に書ける人（メンバーなど）が、行どうしの暗号文を入れかえると、シフトに別の人の名前が出ます。名前は読まれませんが、この入れかえには気づけません（暗号文の中身を書きかえた場合は、復号に失敗するので気づけます）。
- シフトの日時は平文のまま。要るなら同じしかたで暗号化する。
- 版2（シフト希望）で平文に増えたもの: シフトの状態（外した）、店長が時間を変えたかどうか、受付の期間としめきりの日、必要な人数、アカウントとスタッフ（名前の行）のひもづけ（`staff_links`）。自由な文字の列は足していない。
- `staff_links` があるので、DB を見られる人（漏れたとき、ダッシュボードを見る学習者と Yuki）は、ログインのメールと、名前の行・シフトの日時を結びつけられる。**メールに名前が入っていれば、名前を復号しなくても、名前とシフトがつながる。** だから「ログインのメールに名前を入れない」は、必ず守ること。
- 同じ職場のスタッフには、どのアカウントがどの名前か（`staff_links`）も、ほかの人のアカウント id も見えない（`staff_links` はポリシーなし・revoke、`workspace_members` は自分の行か店長だけ）。
- 名前の先取り: 他人の名前を先にえらんだスタッフは、サーバーから見てその人になる。上げた日・最初の日は、店長の前で全員がえらぶ。まちがいは店長（Yuki）が外し、外された人は同じ名前をえらび直せない（`claim_blocks`）。
- 同僚の名前は個人情報。導入の前に、**職場（会社）の許可を取る**。

## ファイルの一覧

| ファイル | 中身 |
| --- | --- |
| `crypto.js` | 鍵づくり・暗号化・復号 |
| `rules.js` | 決まりと計算（日本の今日、30分きざみ、受付の期間、足せるか・取り消せるか、必要な人数と不足）。import なし。SQL の RLS と同じ決まりを、お試しモードとメッセージのために持つ |
| `store.js` | 学習者が呼ぶ部品。暗号化した名前の保存、合言葉の設定・確認・変更、シフト希望・期間・全体表・削る（下の「部品（store.js）」） |
| `memory-backend.js` | テスト用の保存先（メモリだけ）。学習者の `lib/` には入れない |
| `local-backend.js` | ブラウザの localStorage に保存する保存先（お試しモード）。`rules.js` で、サーバーと同じものを断る |
| `supabase-backend.js` | Supabase に保存する保存先（client は外から渡す） |
| `schema.sql` | 新しく入れるときの SQL。いつも最後の形（版2） |
| `upgrade-002-requests.sql` | 前の版（版1）の DB を版2へ上げる SQL。2回流しても安全。合わない行があれば何も変えずに止まる |
| `verify-002.sql` | 流したあとの確かめの SQL。なりかわって決まりを確かめ、最後に rollback する |
| `upgrade-003-function-grants.sql` | 版2の DB で、`is_member`・`is_manager` をログインした人だけが呼べるようにする SQL。行に触らない。2回流しても安全。アプリは流す前も後も同じに動く |
| `verify-003.sql` | upgrade-003 のあとの確かめ。読むだけ（`has_function_privilege` の4行を出す） |
| `demo/` | 動く見本（localStorage で動く） |

`crypto.js`・`rules.js`・`store.js`・`local-backend.js`・`supabase-backend.js` は、ひな形（`content/project-templates/shift/lib/`）とメンター用の答え（`templates/shift-app-answer/lib/`）に、1字も同じ中身で写してあります（`tests/unit/project/templates.test.ts` で確かめる）。直すときは3か所とも直します。

## 部品（store.js）

日付は `"YYYY-MM-DD"`、時間は `"HH:MM"`（30分きざみ。終了だけ `"24:00"` もある。終了の `"00:00"` は部品が `"24:00"` に直す）。期間は `{ id, start, end, deadline }`。断るときは、日本語の `message` を持つ `Error` を投げます。並べかえ・数え上げ・表示の文は全部部品が作るので、学習者は返ってきた配列を `for` で回すだけです。

前からある部品:

| 関数 | 戻り値 | 説明 |
| --- | --- | --- |
| `setupWorkspace(backend, passphrase)` | `Promise<CryptoKey>` | はじめて合言葉を決める。鍵を返す |
| `unlock(backend, passphrase)` | `Promise<CryptoKey \| null>` | 合言葉が合っていれば鍵、ちがえば `null` |
| `changePassphrase(backend, oldKey, newPassphrase)` | `Promise<CryptoKey>` | 合言葉を変え、全員の名前を新しい鍵で作り直す |
| `addStaff(backend, key, name)` | `Promise<StaffRow>` | 名前を暗号化して足す。前後の空白を取って同じ名前があれば断る |
| `listStaffNames(backend, key)` | `Promise<{ id, name, claimed, mine }[]>` | 名前の一覧。`claimed` はだれかがえらんだ名前、`mine` は自分がえらんだ名前。読めない名前は `null` |
| `addShift(backend, { staffId, date, start, end })` | `Promise<ShiftRow>` | 店長むけ（代わりに入れる）。同じシフトが外した状態で残っていれば、足さずに戻す |

シフト希望で足した部品:

| 関数 | 戻り値 | 説明 |
| --- | --- | --- |
| `getMe(backend)` | `Promise<{ role, staffId, trial }>` | 自分の役（`"manager"` / `"member"`）と、えらんだ名前（無ければ `null`）。本番では `trial` が false |
| `setTrialRole(backend, role)` | `Promise<void>` | お試しで役を切りかえる（どちらにしても、えらんだ名前は外れる）。本番では断る |
| `claimStaff(backend, staffId)` | `Promise<void>` | 自分の名前をえらぶ。店長もえらべる |
| `releaseStaff(backend, staffId)` | `Promise<void>` | 店長。名前のひもづけを外す。外された人は、同じ名前をえらび直せない |
| `listPeriods(backend)` | `Promise<{ id, start, end, deadline, label }[]>` | 期間の一覧。まだ終わっていないものを早い順、終わったものはそのあと新しい順 |
| `addPeriod(backend, { start, end, deadline })` | `Promise<void>` | 店長。期間を作る（31日まで、ほかの期間と重ならない） |
| `setPeriodDeadline(backend, periodId, date)` | `Promise<void>` | 店長。しめきりを変える |
| `deletePeriod(backend, periodId)` | `Promise<void>` | 店長。期間を消す（シフトは消えない） |
| `addMyShift(backend, periodId, { date, start, end })` | `Promise<ShiftRow>` | 自分のシフトを足す。表示中の期間の日だけ |
| `listMyShifts(backend, periodId)` | `Promise<{ id, date, start, end, status, edited, canCancel, label, note }[]>` | 自分の分だけ。`note` は `""`・「店長が外しました」・「店長が時間を変えました」 |
| `cancelMyShift(backend, shiftId)` | `Promise<void>` | 自分のシフトを取り消す（行を消す） |
| `getEntryStatus(backend, periodId)` | `Promise<{ deadline, open, text }>` | しめきりの表示。`open` が false なら入力の欄を隠す |
| `setWeekdayRequired(backend, weekday, required)` | `Promise<void>` | 店長。曜日の必要な人数（`weekday` は `"日"`〜`"土"`） |
| `setDayRequired(backend, date, required)` | `Promise<void>` | 店長。その日だけの必要な人数 |
| `clearDayRequired(backend, date)` | `Promise<void>` | 店長。その日を曜日の数に戻す |
| `listDayBoard(backend, key, periodId)` | `Promise<{ date, label, required, special, count, diff, short, shortText, who, shifts }[]>` | 全体表。期間の全部の日。足りない日だけ `shortText` が `"-1"` など |
| `listAllShifts(backend, key, periodId)` | `Promise<{ id, staffId, name, date, start, end, status, edited, label, note }[]>` | 店長の一覧。外した行もふくむ |
| `cutShift(backend, shiftId)` | `Promise<void>` | 店長がシフトを外す（行は消さない） |
| `changeShiftTime(backend, shiftId, { start, end })` | `Promise<void>` | 店長がシフトの時間を変える |
| `restoreShift(backend, shiftId)` | `Promise<void>` | 店長。外したシフトを戻す |
| `deleteShift(backend, shiftId)` | `Promise<void>` | 店長。行ごと消す |

呼び方のまちがいも日本語で断ります（`periodId` が空・見つからない →「期間をえらんでください」、`key` が無い →「鍵（key）を渡してください」）。

store.js が先に断るのは、端末の時計に関係ないもの（空の欄、30分きざみでない時間、終了が開始以前、表示中の期間でない日付、名前をえらんでいない、店長が手を入れた日、同じシフト、1日4つ、期間の形）だけです。今日との前後としめきりは、先に断らずに送ります。本番ではサーバー（日本時間）が決め、お試しでは `local-backend.js` が `rules.js` で決めます。端末の時計がずれていても、まちがって断りません。

お試しモードの `releaseStaff` は、ひもづけを外すだけで、同じ名前をえらび直すのを止めません（1つのブラウザに1人しかいないため）。えらび直しを止める（`claim_blocks`）のは、本番の DB だけです。

## 保存先の約束（local・memory・supabase が同じ名前で持つ）

前からある7つ（`getWorkspace`・`putWorkspace`・`listStaff`・`putStaff`・`listShifts`・`putShift`・`replaceAll`）に加えて、`getMe`・`setTrialRole`・`listClaims`・`claimStaff`・`releaseStaff`・`deleteShift`・`setShiftStatus`・`setShiftTime`・`listPeriods`・`putPeriod`・`setPeriodDeadline`・`deletePeriod`・`getRequired`・`putWeekdayRequired`・`putDateRequired`・`deleteDateRequired` を持ちます。

- `listShifts(from?, to?)` は日付の範囲（両端をふくむ）。引数なしなら全部。supabase は 1000 行ずつ読みつぐ。
- `putShift` は足すだけ（スタッフに update が無いため）。
- supabase の `getMe` は rpc `get_me`。関数が無いとき（前の版の DB）は「データベースの準備が古いです。Yuki に知らせてください」。職場がまだ無いとき（店長の最初のログイン）は、rpc を呼ばずに店長として返す。
- supabase はエラーを `error.code` で言いかえる: 42501 →「しめきりを過ぎているか、受付の期間の外か、自分のシフトではありません」、23505 →「同じシフトが、もう入っています」、23P01 →「ほかの期間と重なっています」、23514 →「入れた値の形がちがいます」。
- supabase の `deleteShift`・`setShiftStatus`・`setShiftTime` は、変わった行が0行なら 42501 と同じ文で投げる（RLS は断ってもエラーを返さないことがあるため）。
- local は、前のデータ（30分きざみでない行や、重なった行）もそのまま読める。古い行は検査しない。決まりは新しい書きこみだけに当てる。これは練習のためで、守りではない。

## 見本を開く

リポジトリのルートで、静的サーバーを立てます。

```
npx serve templates/shift-privacy
```

表示された URL の `/demo/` を開きます（例: `http://localhost:3000/demo/`）。Python があれば `python3 -m http.server -d templates/shift-privacy` でも構いません。`file://` で直接開くと、ES モジュールが読めないので動きません。

自動で確かめるには、次を実行します。本物のブラウザ（Chromium）で、次を確かめます。

```
npm run templates:check
```

確かめること:
- 短い合言葉（12 文字未満）は断られる。
- 設定した合言葉で名前とシフトを足せる。localStorage と「サーバーの中身」の表示に名前と合言葉が出ない。URL に合言葉が出ない。
- 「サーバーの中身」に、ほかのアプリのキーが出ない。
- 読みこみ直したあと、違う合言葉は断られ、正しい合言葉で名前が出る。
- 合言葉の変更で、確認の入力が合わないときは断られ、保存が変わらない。
- 合言葉を変えたあと、古い合言葉は断られ、新しい合言葉で「山田 花子」が出て、localStorage に名前と合言葉が無い。
- `<img src=x onerror="window.__x=1">` という名前が、文字として出て、`window.__x` が定義されない。
- 画面の幅が 390px でも、横スクロールしない。

## Supabase で使う手順

流す前に必ず読んでください。メンターと学習者の手順は `docs/shift-supabase-setup.md` にあります（こちらは仕組みの説明）。

- 新しく入れるなら `schema.sql` だけ。前の版の DB があるなら `upgrade-002-requests.sql`（2回流しても安全。合わない行があれば何も変えずに止まる）。
- 流したあとは `verify-002.sql` で確かめる。ログインした人になりかわって守るべきことを確かめ、最後に rollback する。
- 版2の DB がもうあるなら、`upgrade-003-function-grants.sql` を流して `verify-003.sql` で確かめる（`is_member`・`is_manager` を anon が呼べないようにする。`schema.sql` にはもう入っている）。

0. Supabase のプロジェクトを作ったら、まず**公開のサインアップを止める**（Authentication の設定で「Allow new users to sign up」をオフにする）。ログインは招待制です。新しい人は、ダッシュボードの Authentication > Users から、メールで招待します。止めないと、だれでもアカウントをつくって、職場をつくれてしまいます。
1. SQL エディタで `schema.sql`（前の版からなら `upgrade-002-requests.sql` → `upgrade-003-function-grants.sql`）を流す。
2. RLS を確かめる。
   - 9 つの表すべてで RLS が有効になっていること（Table Editor に表示される）。前からの `workspaces`・`workspace_members`・`staff`・`shifts` と、新しい `staff_links`・`claim_blocks`・`shift_periods`・`required_weekdays`・`required_dates`。`staff_links`・`claim_blocks` はポリシーが0個なのが正しい（関数だけが読み書きする）。
   - `verify-002.sql` が「確かめ OK」で終わること。
   - 2つのアカウント（店長とスタッフ）での手の確かめ（`docs/shift-supabase-setup.md` の (1)〜(15)）。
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

職場の行は直接 insert できません（RLS が断ります）。`create_workspace` を通すと、職場の行と、呼んだ人の manager の行が1つのトランザクションで入ります。SQL エディタ（service role）で職場を入れるときも、`workspace_members` に manager の行を必ず入れてください。manager がいない職場は、だれも合言葉を変えられません。ほかの人は、manager が `workspace_members` に足します。

メンバーの足し方:
1. 足したい人を、Authentication > Users から招待する。招待を送った時点で、その人の `auth.users` の id（uuid）ができる。Users の一覧で見られる。
2. その id で `workspace_members` に行を足す。最初のうちは、Yuki が Supabase の SQL エディタで次のように入れる（SQL エディタは管理者の権限で動き、RLS を通りません）。

```sql
insert into workspace_members (workspace_id, user_id, role)
values ('<職場の id>', '<その人の auth.users の id>', 'member');
```

3. その人には、職場の id と合言葉を手渡しする。足されていない人は、合言葉が合っていても `unlock` が null になり、「合言葉が違います」と出る（RLS で職場の行が 0 件に見えるため）。合言葉を疑う前に、`workspace_members` に入っているか確かめる。

学習者のアプリで manager が足せるようにするなら、手順 2 の insert を client から呼ぶ画面を作る。`schema.sql` の `members_insert` は manager の insert だけを通し、manager でない人や、自分で自分を足すことは断ります。そのときは、その人の id を manager がどう知るか（例: 本人が画面に出した id を伝える）を決めておく。

最後の manager を外したり member に下げたりすることは、DB が断ります。

名前のひもづけ（版2）:
1. 店長が、アプリで名前を足す（`addStaff`）。
2. 本人が最初のログインで、自分の名前をえらぶ（`claimStaff` → rpc `claim_staff`）。1つのアカウントは、1つの職場で名前を1つだけ。
3. まちがいは店長が外す（`releaseStaff` → rpc `release_staff`）。外されたアカウントは `claim_blocks` に入り、同じ名前をえらび直せない。SQL エディタには `auth.uid()` が無いので `release_staff` は呼べない。手で外すときは `docs/shift-supabase-setup.md` の 9-e。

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
- 最後の manager の `auth.users` のアカウントを消そうとすると、DB が断ってエラーになることがあります。先に、別の人を manager にします。

## 学習者が作るところ、Yuki が用意するところ

学習者が作る:
- 画面と機能（スタッフの一覧、シフトの入力・表示、役の切りかえ、名前をえらぶ、受付の期間、わたし・みんなの表、しめきり、必要な人数、削る）
- 本番のコードでは、`iterations` を渡さない（既定の 600000 を使う）。小さい値（1000 など）はテスト専用で、渡すと合言葉を当てられやすくなる
- 合言葉を配る画面、合言葉を変える画面

Yuki が用意する:
- このひな形（暗号化の部分は初心者には難しいので、ここは触らせない）
- Supabase のプロジェクトと、`schema.sql`（または `upgrade-002-requests.sql`）を流して、RLS と `verify-002.sql` で確かめるところ
- 最初の店長のログイン用アカウント（招待）。職場と manager の行は、店長が `setupWorkspace` を呼べば `create_workspace` が入れるので、Yuki は入れない
- 職場の許可を取ったかの確認
