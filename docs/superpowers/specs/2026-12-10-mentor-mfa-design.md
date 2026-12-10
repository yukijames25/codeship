# メンターの二段階認証（MFA）の設計

日付: 2026-12-10 / 決めた人: 設計者（オーナーの Yuki さんから「今は任せる。あとで変えられるように」と言われた。決めたことには【決定】と理由を書く）
関係: `src/lib/auth.ts`、`src/proxy.ts`、`src/app/mentor/**`、`src/app/login/actions.ts`、`supabase/migrations/20261203000000_r1_core.sql`（`is_mentor()`）

この文書は設計だけです。コードと DB はまだ変えていません。

## 目的

メンターは、全員の提出を読める・公開を取り消せる・パスワード再設定のリンクを作れる。パスワードだけで入れると、パスワードがもれたときの被害がいちばん大きい。メンターのアカウントに、認証アプリ（TOTP、6けたのコード）での二段階認証を入れる。Supabase Auth の無料枠の機能だけを使う。

## やること

- 方針を **1か所** で切りかえる: `src/config/mfa.ts` の `MENTOR_MFA_POLICY`（`"off"` / `"optional"` / `"required"`）。最初は `"required"`。
- 登録: ログイン後、はじめてメンターの画面を開くと、QR コード・文字の秘密鍵・6けたの入力欄が出る。
- ログイン後の確認: 登録ずみのメンターは、パスワードのあと（`aal1`）にコード入力の画面へ。正しければ `aal2`。
- サーバー側で守る: `requireMentor` と、メンター用のすべての Server Action・Route Handler で `aal2` を確かめる。
- 予備の2つめの認証アプリ（別の端末）を登録できる設定画面。
- 鍵をなくしたときの手順書（Yuki さん用）。
- DB 側の二重の守り: 新しい migration で `is_mentor()` に `aal2` を足す（下の「DB の二重の守り」）。

## やらないこと

- SMS・電話での認証（有料。【決定】使わない）。
- バックアップコード。【決定】使わない。理由: 入っている `@supabase/auth-js` 2.120.0 に `mfa.recoveryCodes` はあるが `@experimental` で、クライアントの `experimental.recoveryCodes` とサーバー側の設定が要る。無料枠のホスト版で使える保証がない。代わりに「2つめの認証アプリ」と手順書で備える。正式になったら見直す。
- 学習者の MFA。学習者の画面・API・RLS は何も変えない。
- メンターがアプリの画面から、ほかの人の認証を消す機能（乗っ取られたメンターが使えてしまうので作らない）。
- パスキー（WebAuthn）。

## 考えたやり方（Approaches）

1. **アプリだけで守る**（`requireMentor` などで `aal2` を確かめる）。
   弱点: Supabase の URL と publishable key は公開されている。パスワードを盗んだ人は、アプリを通らずに supabase-js で直接ログインし（`aal1`）、`is_mentor()` の RLS で全員の提出を読める。読み取りが守れない。
2. **アプリ + DB で守る**（1 に加えて、`is_mentor()` が `aal2` のときだけ true）。← **採用**
   公開の取り消し・リンク作成は service role で動くので、アプリ側の確認が守る。読み取りは RLS が守る。両方ないと「乗っ取り」を止められない。
3. **proxy だけでリダイレクトする**。不採用。Next.js 16 の docs（`file-conventions/proxy.md`、`guides/data-security.md`）も「Server Function ごとに確かめる。proxy だけに頼らない」と書いている。proxy は今のまま、セッションの更新と未ログインの転送だけ。

【決定】2 を採用。DB の migration は Yuki さんが手で流すので、流す前もアプリは 1 の強さで動く。

## 方針の切りかえ（1か所）

`src/config/mfa.ts`:

```ts
export type MentorMfaPolicy = "off" | "optional" | "required";
export const MENTOR_MFA_POLICY: MentorMfaPolicy = "required";
```

判定は純粋な関数 `mentorMfaGate(policy, { currentLevel, hasVerifiedFactor })` が返す `"ok" | "enroll" | "verify"` だけで行う（テストしやすく、変えるのもここだけ）。

| 方針 | 認証アプリなし | 認証アプリあり・aal1 | aal2 |
|---|---|---|---|
| off | ok | ok | ok |
| optional | ok（設定画面から登録できる） | verify | ok |
| required | enroll | verify | ok |

- 【決定】環境変数での上書きは作らない。理由: 本番で気づかないうちに `off` になる道を作らないため。変えるときはコードを1行変えてデプロイする。
- 例外が1つ: DB の migration を流したあとは、DB が常に `aal2` を求める。`off` / `optional` に戻すときは、下の「戻す SQL」も流す（migration ファイルの先頭にも書く）。

## aal の読み方（サーバー）

- 【決定】`supabase.auth.getClaims()` の `claims.aal` を使う。署名を確かめたトークンのクレームなので信用できる。
- 【決定】`mfa.getAuthenticatorAssuranceLevel()` を **引数なし** で使わない。2.120.0 の実装は Cookie のセッションを確かめずにデコードし、`session.user.factors` も Cookie の中身を使う（`GoTrueClient.js` の `_getAuthenticatorAssuranceLevel`）。認可の判断には使えない。
- 認証アプリがあるか: `getUser()`（サーバーで確かめる。`requireUser` がもう呼んでいる）の `user.factors` で `status === "verified"` かつ `factor_type === "totp"` を数える。
- 部品は `src/lib/mfa.ts` にまとめる: `readMentorMfaState()`、`mentorMfaGate()`。

## 流れ

### 登録（はじめて）: `/mentor/mfa/setup`

1. ログイン → メンターの画面 → `requireMentor` が `enroll` を見て `/mentor/mfa/setup` へ。
2. ページを開くと Server Action が、前に途中でやめた未確認の TOTP を `mfa.unenroll` で消してから、`mfa.enroll({ factorType: "totp", friendlyName, issuer: "codeship" })`。
   - `friendlyName` はユーザーの中で重ならないこと（例: `スマホ-<日時>`）。
3. 返ってきた `totp.qr_code`（SVG）を `data:image/svg+xml;utf-8,` + `encodeURIComponent` で `<img>` に出す。`totp.secret` は文字で出す（コピーできる、4文字ずつ区切る）。どちらもログに出さない・保存しない。
4. 6けたを入れる → Server Action で `mfa.challengeAndVerify({ factorId, code })`。Server Action の中なので、`aal2` になった新しいトークンが Cookie に書かれる。
5. 成功 → 「予備のアプリも登録してください」の案内つきで `/mentor` へ。

### ログイン後（2回目から）: `/mentor/mfa/verify`

1. `login` の Server Action: ログイン後、役割が mentor で gate が `ok` でなければ、`/mentor/mfa/verify`（または setup）へ。学習者はこれまでどおり `/` へ。
2. コード入力 → `mfa.challenge({ factorId })` → `mfa.verify({ factorId, challengeId, code })`。認証アプリが2つあるときは、どれで入れるかをえらべる（既定は最初のもの）。
3. 成功 → `next` へ（使ってよい値は下の「`next` に使ってよい値」だけ。ほかは `/mentor`）。トークンを更新しても `aal2` は続くので、ログアウトまで聞き直さない。
4. まちがいの回数は Supabase の既定の回数制限にまかせる。画面は同じメッセージを出すだけ。

#### `next` に使ってよい値（ここが唯一の決まり）

【決定】verify の `next` に使ってよいのは、次の2種類だけ。判定は `src/lib/mfa.ts` の `safeMfaNext(next)` 1か所にまとめ、verify のページ・action・`requireMentor`・パスワード再設定は全部これを使う。

1. `/mentor` 以下のパス: `/mentor` ちょうど、または `/mentor/` で始まるもの（例: `/mentor/learners/<ID>`）。
2. `/auth/set-password` ちょうど（パスワード再設定から来たとき）。

- それ以外は全部 `/mentor` にする。例: 空、`/`、`/mentorx`、`/auth/set-password/x`、`//example.com`、`https://example.com/mentor`、`/mentor\..`（`\` を含む）、`/auth/callback`。
- クエリ（`?`）やハッシュ（`#`）が付いた値は、許すパスに当たっても付けたまま使わない（パスの部分だけを見て、合えばパスだけを返す）。

### 守る場所（サーバー側、全部）

- `requireMentor()`: 役割を見たあと gate。`enroll` → `/mentor/mfa/setup`、`verify` → `/mentor/mfa/verify?next=...`。メンターの全ページと `learners/[id]/actions.ts` はこれで守られる。
- メッセージで返す Server Action（`ai-check`、`invite`）: 新しい `getMentorAccess()` が `"ok" | "signed_out" | "not_mentor" | "mfa"` を返す。`mfa` なら「確認コードの入力がまだです。ページを読みなおしてください。」を返す。`getUserRoleOrNull` はメンター判定に使わない。
- service role（`createSupabaseAdminClient`）は、gate が `ok` になったあとにだけ作る（今と同じ順番を守る）。
- メンター専用の Route Handler は今は無い。作るときは `getMentorAccess()` で 401/403 の JSON を返す。
- MFA の画面自身（setup / verify / 設定）は `requireMentorSignedIn()`（役割だけ見る、gate は見ない）を使う。ループしない。
- proxy は変えない（gate をしない）。
- パスワード再設定（`/auth/set-password`）: 下の「パスワード再設定」。

### パスワード再設定（`/auth/set-password`）

今の `setPassword`（`src/app/auth/set-password/actions.ts`）は `getUser()` と `updateUser({ password })` しか呼ばない。再設定のリンク（Supabase の `/recover` や `createInvite` のリンク）で入ったセッションは `aal1` なので、Supabase が `aal2` を求めなければ、メールを開けただけの人がメンターのパスワードを変えられてしまう。

【決定】Supabase のエラーコード（`insufficient_aal` など）には頼らない。`updateUser` を呼ぶ **前に** アプリで決める。

- 条件（全部そろったら止める）:
  1. 役割が `mentor`（`profiles.role`。自分の行は `aal1` でも読める）。
  2. `getUser()` の `user.factors` に `factor_type === "totp"` かつ `status === "verified"` のものが1つ以上ある。
  3. `getClaims()` の `claims.aal !== "aal2"`。
- 止めたら `/mentor/mfa/verify?next=/auth/set-password` へ redirect する。コードを入れると `safeMfaNext` が `/auth/set-password` をそのまま通すので、再設定の画面にもどる。
- 方針（`off` / `optional` / `required`）には関係なく、認証アプリが登録ずみなら必ず確かめる。認証アプリが無いメンター（まだ登録前）は、今までどおり再設定できる（確かめるコードが無いため）。学習者は何も変わらない。
- 判定は `src/lib/mfa.ts` の `needsMfaForPasswordChange()` 1つにまとめる。役割・factor・aal のどれかが読めない（エラー）ときは「止める」側にたおす: `updateUser` を呼ばず、今と同じ「パスワードを設定できませんでした。時間をおいてもう一度お試しください」を返す（学習者を verify へ送らないため、redirect はしない）。
- どこで確かめるか: **ページと action の両方**。
  - ページ（`page.tsx`）: 開いたときに確かめて redirect する。入力してから止められることが無いようにするため。
  - action（`setPassword`）: `updateUser` の直前にもう一度確かめる。Server Action はページを通らずに直接呼べるので、こちらが本当の守り。止めるときは `redirect()` を使う（`try` の外で呼ぶ。`redirect` は例外を投げるため）。
- Supabase 側のチェック（`aal2` を求めるエラー）は二重目の守りとして残す。`updateUser` がエラーを返したら、今と同じ「パスワードを設定できませんでした…」を出す。エラーコードがどれでも動きが変わらないので、実際のコードを確かめる必要は無い。

### 学習者

何も変わらない。gate は `role === "mentor"` のときだけ動く。DB の変更も `is_mentor()` だけで、学習者が自分の行を読む条件（`user_id = auth.uid()`）はそのまま。

## 設定画面と予備: `/mentor/mfa`

- 登録ずみの認証アプリの一覧（名前・登録日）。知らないものがあれば乗っ取りのしるし、と書く。
- 「予備を追加」: 2つめの端末で登録（`aal2` のときだけ。Supabase も、認証アプリがあるときの追加に `aal2` を求める）。
- 「消す」: `mfa.unenroll`。【決定】最後の1つは消せないようにする（`required` のとき）。理由: 消すと次のログインで登録からやり直しになり、その間は誰でも登録できる。
- 【決定】2つ登録をすすめる（必須にはしない）。理由: 予備が無くても手順書で戻れる。必須にすると最初の登録がむずかしくなる。

## 鍵をなくしたとき（Yuki さん用の手順書）

Supabase にバックアップコードは無い（上の「やらないこと」）。

1. 予備の認証アプリがあれば、それで入る → 設定画面で、なくした方を消す → 新しい端末を登録。
2. 予備も無いとき（ダッシュボードで消す）:
   - Supabase のダッシュボード → Authentication → Users → `<MENTOR_EMAIL>` → MFA の factor を削除。
   - または SQL Editor で、まず確かめる: `select id, friendly_name, factor_type, status, created_at from auth.mfa_factors where user_id = '<MENTOR_USER_ID>';`
   - 消す: `delete from auth.mfa_factors where id = '<FACTOR_ID>';`
3. すぐにログインして登録し直す（`required` では、消してから登録までの間が弱い）。
4. 乗っ取りが心配なときは、パスワードも変える。
5. Supabase のダッシュボードのアカウント自体にも二段階認証を入れておく（ここが最後の鍵になるため）。

## DB の二重の守り（新しい migration）

【決定】入れる。理由は Approaches の 1 の弱点（直接 API で読める）。ファイル: `supabase/migrations/20261213000000_mentor_mfa.sql`（既存の migration は変えない）。

```sql
create or replace function public.is_mentor()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.profiles
                 where id = (select auth.uid()) and role = 'mentor');
$$;
```

- `is_mentor()` を使うすべてのメンター用ポリシー（profiles・submissions・development・r4・ヒント・error_logs）が、1つの変更で `aal2` を求める。ポリシー自体は書きかえない。
- `aal1` のメンターでも、自分の profiles の行は `id = auth.uid()` で読める。`requireUser` と login の役割チェックは動く。
- 流す前: アプリは動く（アプリ側の gate だけ）。流したあと: `aal1` のメンターには他人の行が見えない（空になる）。
- 流す順番: アプリをデプロイ → Yuki さんが認証アプリを登録 → この SQL を流す。
- 戻す SQL（`off` / `optional` に戻すとき）: r1 と同じ本文（`aal` の行が無いもの）で `create or replace` する。migration ファイルの先頭のコメントに全文を書く。

## 自動チェック用の Chrome のセッション

【決定】自動のチェック（Chrome で画面を確かめるセッション）は、メンターとして動けなくなる。コードの入力に Yuki さんが要る。

- TOTP の秘密鍵をチェック用に保存しない（それをすると二段階の意味がなくなる）。
- メンター画面の確認は、(a) Yuki さんがその Chrome でコードを1回入れてから頼む（ログアウトまで `aal2` が続く）、または (b) 手で確かめる。学習者としてのチェックは今までどおり。

## テスト

- 単体（vitest, `tests/unit/auth/`）:
  - `mentorMfaGate`: 3つの方針 × 状態の表を全部。
  - `requireMentor`: 学習者 → 404、メンター aal1 → verify へ、認証アプリなし → setup へ、aal2 → 通る（Supabase はモック）。
  - `getMentorAccess` と `ai-check` / `invite` の action: `mfa` のメッセージ、service role を作らないこと。
  - setup / verify の action: 6けた以外は送らない、まちがいのメッセージ、未確認の factor を先に消す。
  - `safeMfaNext`: 表で全部。通る → `/mentor`、`/mentor/learners/<ID>`、`/auth/set-password`。`/mentor` になる → 空、`/`、`/mentorx`、`/auth/set-password/x`、`/auth/callback`、`//example.com`、`https://example.com/mentor`、`\` を含むもの。`/auth/set-password?x=1` → `/auth/set-password`。verify の action が成功したとき、この結果へ redirect すること（`next=/auth/set-password` で `/auth/set-password` へ行く）。
  - `needsMfaForPasswordChange` と `setPassword`: メンター・verified TOTP あり・`aal1` → verify（`next=/auth/set-password`）へ redirect し、`updateUser` を **呼ばない**。メンター・`aal2` → `updateUser` を呼ぶ。メンター・認証アプリなし → 呼ぶ。未確認（unverified）の factor だけ → 呼ぶ。学習者 → 呼ぶ。役割や claims が読めない → 呼ばず、「時間をおいて」のメッセージ。`set-password/page.tsx` も同じ条件で redirect すること。
  - `login` の action: メンター → verify / setup、学習者 → `/`。
  - 見張り: `src/app/mentor/**/actions.ts` と `/mentor` 以下の `page.tsx` が `requireMentor` か `getMentorAccess` を使っていること（ファイルを読んで調べる）。
- DB（PGlite, `tests/db/mentor-mfa-rls.test.ts`）: テスト用の shim に `auth.jwt()` を足す（`request.jwt.claims` を読む）。メンター aal1 → 他人の提出が 0 行・自分の profile は読める、aal2 → 全員読める、学習者は aal に関係なく自分の行だけ。
- ブラウザ（Playwright, `--trace off`）: 本物の TOTP は使わない。自動テストは作らない。下の手での確認にする。
- 手での確認: 登録 → ログアウト → ログイン → コード → メンター画面。予備の追加・消す。migration を流したあとも学習者の画面が今までどおり。

## 画面の言葉（やさしい日本語）

- setup の見出し: 「二段階認証を登録します」
- 説明: 「スマホの認証アプリ（Google Authenticator など）で、この QR コードを読みとってください。読めないときは、下の文字を入力してください。」
- 入力欄: 「アプリに出ている6けたの数字」 / ボタン: 「登録する」
- verify の見出し: 「確認コードを入れてください」 / 説明: 「認証アプリに出ている6けたの数字を入れてください。」 / ボタン: 「確かめる」
- まちがい: 「数字がちがうか、時間がすぎました。アプリの新しい数字を入れてください。」
- 6けたでない: 「6けたの数字を入れてください。」
- 予備の案内: 「スマホをなくしたときのために、別の端末にも登録しておくと安心です。」
- 最後の1つを消すとき: 「最後の1つは消せません。先に新しい端末を登録してください。」
- action の `mfa`: 「確認コードの入力がまだです。ページを読みなおしてください。」

## Yuki さんがすること

1. Supabase のダッシュボード → Authentication → Multi-Factor で、TOTP（App Authenticator）が有効か確かめる（無料。新しいプロジェクトは最初から有効）。Phone は有効にしない（有料）。
2. デプロイのあと、すぐにメンターでログインし、スマホの認証アプリに登録する。
3. 設定画面で、2つめの端末（または別のアプリ）も登録する。2つを持っておく。
4. そのあとで `20261213000000_mentor_mfa.sql` を SQL Editor で流す。
5. Supabase のダッシュボードのアカウントにも二段階認証を入れる。
6. 方針を変えたいとき（「やっぱりこっち」）: `src/config/mfa.ts` の1行を変える。`off` / `optional` に戻すときは「戻す SQL」も流す。
