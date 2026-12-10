# シフト管理アプリ: 残りの抜け（S63・S39）を直す 設計と計画

日付: 2026-12-10 ／ もと: ギャップレポートの S63（中）と S39（低）。S78（オーナーへの確認）はコードを変えないので、ここでは扱いません。

## 目的

- S63: メンターが codeship の中で、答えのアプリ（`templates/shift-app-answer/`）を見られるようにする。学習者とログインしていない人には、サーバーで断って見せない。
- S39: `public.is_member` と `public.is_manager` を、ログインしていない人（anon）が `/rpc` から呼べないようにする。
- どちらも、学習者のシフトアプリを止めない。新しい SQL を流す前も後も、今のまま動く。

## S63: 答えのアプリを見るメンター専用のページ

- 場所: `src/app/mentor/examples/shift/page.tsx`（新しい）。サーバーのページで、`export const dynamic = "force-dynamic"`（ほかの mentor ページと同じ）。
- 役割を確かめる: 最初の行で `await requireMentor()`（`src/lib/auth.ts:84`）。メンターでなければ `notFound()` で 404、ログインしていなければ `requireUser` が `/login` へ送る（`/mentor` と同じ）。**ファイルを読むのは、確かめたあとだけ**にする。
- ファイルの読み方: `loadTemplateDir(path.join(process.cwd(), "templates/shift-app-answer"))`（`src/lib/project/templates.ts:38`、フォルダ1段まで＝`lib/` も入る）。本番で読めるよう、`next.config.ts` の `outputFileTracingIncludes` に `"/mentor/examples/**": ["./templates/shift-app-answer/**/*"]` を**このページのルートだけ**に足す（`/*` には足さない）。
- 見せ方は2つ。どちらも今ある部品を使う。
  1. **動かして見る**: 新しい小さなクライアント部品 `answer-preview.tsx` が `PreviewPane`（`src/app/development/project/preview-pane.tsx`）に `getFiles={() => files}` を渡すだけ。中は今のプレビューと同じ `buildPreviewHtml` → `runInIframe`（`sandbox="allow-scripts"` だけ、親と別のオリジン）。`config.js` は空なので、お試しモードで動き、Supabase にはつながない。
     - `PreviewPane` に `storageKey` を足す（省けば今の `PROJECT_SANDBOX_KEY`）。答えは `"answer:shift"` にして、メンター自身のプロジェクトの保存と混ぜない。
  2. **コードを読む**: `project-section.tsx` の中の `FileList` を export して使う（文字のまま `<pre>` に出す。HTML として描かない）。
- リンク: `src/app/_components/nav.tsx` のメンターの所（進捗・招待の横）に「作例」を足す。`profile.role === "mentor"` のときだけ出る所なので、学習者の画面には名前も出ない。
- 画面の文（やさしい日本語）: 見出し「作例: シフト管理（答え）」、注意「学習者には見せません。画面の写真やコードを学習者に送らないでください」。

## S39: 関数の権限をしめる（upgrade-003）

- 新しいファイル（今のファイルは変えない。`upgrade-002-requests.sql`・`verify-002.sql` はそのまま）:
  - `templates/shift-privacy/upgrade-003-function-grants.sql`
  - `templates/shift-privacy/verify-003.sql`
- upgrade-003 の中身（決まりは upgrade-002 と同じ: 1つのトランザクション、先に調べる、2回流せる、行に触らない）:
  1. 先に調べる: `public.shift_periods` が無ければ「先に upgrade-002 を流してください」で止まる。
  2. `revoke all on function public.is_member(uuid), public.is_manager(uuid) from public, anon;`
  3. `grant execute on function public.is_member(uuid), public.is_manager(uuid) to authenticated;`
  4. 最後に自分で確かめる: `has_function_privilege('anon', …, 'execute')` が false、`authenticated` が true でなければ例外。通れば「上げ終わりました（版3の権限）」と出す。
- `schema.sql`（新しく入れる形）にも同じ revoke / grant の2行を、権限の節（`get_me` などの revoke のとなり）に足す。手順書の「schema.sql はいつも最後の形」を守るため。マイグレーションや upgrade ファイルではないので、足してよいものとする。
- アプリが止まらない理由:
  - ポリシーと関数の中から呼ぶのは `authenticated` の人か、持ち主（security definer）なので、実行権は残る。
  - anon は表の権限がもともと無い（`schema.sql:675-680`）ので、ポリシーまで来ない。anon の動きは変わらない。
  - `get_me` の `schema_version` は 2 のまま（アプリは `< 2` だけを「古い」とみなす）。流す前のアプリも DB も、そのまま動く。
- verify-003.sql: 読むだけの `select`。4行（is_member・is_manager × anon・authenticated）の結果を出し、合わなければ「確かめ NG: …」の例外。何も残さない。

## テスト

- `tests/unit/mentor-examples-page.test.tsx`（新しい。`tests/unit/review/ai-check.test.ts` と同じく `@/lib/auth` を vi.mock）
  - 学習者: `requireMentor` が 404 で止めると、ページは投げ、`loadTemplateDir` は呼ばれない。
  - メンター: `index.html`・`app.js`・`lib/store.js` の名前と、注意の文が出る。
- `tests/unit/answer-visibility.test.ts`（新しい）: `src/` の中で `shift-app-answer` と書いてあるのが `src/app/mentor/` の下と `next.config.ts` だけか（あとで役割を確かめないページが足されるのを防ぐ）。
- `tests/browser/smoke.spec.ts`: ログインしていないと `/mentor/examples/shift` はログインへ送られる（`/mentor` の行と同じ形）。答えが iframe で動くことは `project-template.spec.ts` がもう確かめている。
- `tests/db/shift-upgrade-003.test.ts`（新しい。`shift-harness.ts` を使う）
  - 版1 → upgrade-002 の DB: anon で `select public.is_member(…)` が**通る**（今の抜けを示す）。
  - upgrade-003 を流すと、anon は `permission denied`、authenticated は呼べる（メンバーで true、ほかで false）。2回流せる。
  - 流す前と後で、店長とスタッフのシフトの読み書きが同じに動く（`shift-permission-parity` の数ケース）。
  - 新しく入れた形（schema.sql）でも、anon は呼べない。verify-003.sql が通る。
- `tests/db/shift-schema.test.ts` の「schema.sql と upgrade の形が同じ」で、upgrade-002 のあとに upgrade-003 も流す（`proacl` を比べているため）。
- `tests/unit/templates/shift-docs.test.ts`: 手順書に `upgrade-003-function-grants.sql` と `verify-003.sql` の名前がある。
- 確かめ: `npx tsc --noEmit`、`npx vitest run <上のファイル>`、`npm run -s content:check`、`timeout 60 npx eslint <変えたファイル>`、Playwright は `--trace off`。

## 手順書（docs/shift-supabase-setup.md）に足すこと

- 最初の「流す SQL」の一覧に upgrade-003 と verify-003 を足す。
- 新しい節「3-b. 関数の権限をしめる（もう DB があるとき）」: upgrade-002 と同じ形で、**Yuki が読み**、学習者が SQL Editor に全部はりつけて「Run」。「上げ終わりました」を見たら verify-003.sql を流す。アプリの公開と同じ日でなくてよい（流す前も後もアプリは同じに動く）。2回流しても安全。新しく入れるとき（手順 3）は要らない。
- 「困ったとき」の表に1行:「先に upgrade-002 を流してください」と出たら、手順 3-a から。

## やらないこと

- `is_member` / `is_manager` を private スキーマへ移す（全部のポリシーを書き直すことになるので、upgrade が大きくなる）。
- 関数の中で「auth.uid() が null なら断る」を足す（anon が呼べなくなれば要らない。関数の中身を書き直すと、schema と upgrade の形合わせがふえる）。
- `schema_version` を 3 に上げる（アプリの変更と「部品を新しくする」が要る。権限だけの変更には要らない）。
- 答えのアプリを公開 URL（`/p/<ID>/`）に出す・学習者に見せる・ダウンロードさせる。
- 作例を何本も持つしくみ（`visibility: all | mentor`）。今回はシフトの1本だけ。

## Yuki がすること

1. 決める: 設計の「public の RPC は4つだけ」に、例外として `create_workspace`・`rotate_workspace`（版1から）と `is_member`・`is_manager`（ポリシーで使う）を書き足してよいか。どれも authenticated だけが呼べる。
2. 作例のページの場所（`/mentor/examples/shift`）と、ナビの「作例」でよいか。
3. もう DB を作った学習者がいれば、いっしょに upgrade-003 と verify-003 を流す。
