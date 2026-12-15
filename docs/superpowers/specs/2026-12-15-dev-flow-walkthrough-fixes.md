# 開発期の通し確認で見つかった点を直す 設計書

- 日付: 2026-12-15
- 親の設計書: `docs/superpowers/specs/2026-12-14-dev-entry-structured-form-design.md`（項目ごとに書く欄）、`docs/superpowers/specs/2026-12-09-r3-development-planning-design.md`（企画〜タスク分解）、`docs/superpowers/specs/2026-12-09-r4-implementation-design.md`（振り返り）
- 状態: 本番の test アカウントで、開発期の企画 → 要件定義 → 設計 → タスク分解 → 振り返りを通しで確かめた結果（F1〜F7）。原因を調べて、直し方を決めた。まだ直していない（この設計書を書いただけ）。下の決めごとの細かいところは Claude の判断で、理由と、変えるときの場所を書く。

## 1. 目的

通しの確認では、どの画面もエラーなく保存とレビューまで通った。そのうえで、初めての人が迷う・不安になるところが残った。

1. 押したのに何も起きない・画面の中で言っていることが食い違う、の 2 つ（F1・F2）をなくす。
2. 項目ごとの欄の読みにくい所（F3・F4）と、回数の説明（F5）を直す。
3. 振り返りに「AI に相談」が無いのが意図どおりかを、元の設計書で確かめて記録する（F6）。
4. 確かめられなかった 375px の幅を、ログインなしで動く自動の確かめにする（F7）。

守ること:
- DB・migration・環境変数・有料のサービスは変えない。iframe の sandbox も変えない。
- **保存した本文の形と、前に保存した本文の開き方を壊さない**。ひな形（`content/phases/*.yaml`）と評価の問題集（`content/phases/evals/*.yaml`）は書きかえない。`structured.ts` の保証（親の設計書 §8: 開いて組み立て直しても学習者の文が 1 つも変わらない・組み立てを 2 回しても 1 字も変わらない・崩した本文 200 通り）は、そのまま通す。

## 2. F1: 保存のすぐあとの「AI にレビューしてもらう」の 1 回目が効かない

### 原因

保存しているあいだ、レビューのボタンは `disabled` になっていて、押しても何も起きない。何も起きないことの知らせも無い。

- `src/app/development/[phase]/phase-editor.tsx:379-384`: 2 つのボタンはどちらも `disabled={busy !== null}`。
- `phase-editor.tsx:469` と `:212-214`: 保存を押すとすぐ `saveStart` で `busy: "save"` になり、`saveArtifact` の返事が来て `saveDone`（`:215-223`）になるまで続く。
- `phase-editor.tsx:482`: `onReview` も `refs.busy.current` が立っていれば黙って戻る。
- 本番の保存は、ログインの確かめ・プロフィール・成果物とレビューの読み出し・insert を順にする（`src/app/development/actions.ts:119-142`）ので、返事まで 1 秒前後かかる。そのあいだの「レビュー」の押下は消える。ボタンの見た目は `opacity: 0.6`（`src/app/globals.css:202-205`）だけで、押せないことに気づきにくい。

「保存しました」が出たあとに押したときは効く。これは同じ形の小さなアプリ（`next start`、Next 16.5.0、ページの描画に 2 秒かかるようにしたもの。リポジトリには入れていない）で確かめた:
- 保存中に（`disabled` のボタンを）押す → レビューは始まらない（`レビュー中…` が出ない）。
- 「保存しました」のすぐあとに押す → すぐ `レビュー中…` が出て、レビューが返る。サーバーからの描き直しが届いても、書く欄は作り直されず（状態が残る）、スクロールも動かない。

ほかに疑ったが当たらなかったもの（記録）:
- 描き直しで書く欄が作り直され、押した瞬間のボタンが消える → 上の確かめで、状態（「保存しました」）が描き直しのあとも残った。同じ URL の描き直しは新しい区切り（segment）を作らないので、`ScrollBehavior.Default` でもスクロールしない（`node_modules/next/dist/esm/client/components/app-router-state.js:430-490`）。
- Server Action が 1 つずつ送られるので、レビューが保存の描き直しの後ろで待たされる → 上の確かめで、レビューは保存の描き直しが届く前に始まり、返った。
- 保存の直後に保存版の判定が古いまま → `savedRef` は保存できた時点で書きかえる（`phase-editor.tsx:472`）。断るときは赤い文が出るので「何も起きない」とは違う。既にテストあり（`tests/unit/phase-editor.test.tsx` の「保存できた直後（effect の前）にレビューを押しても…」）。

### 決めたこと

| # | 決めたこと | 理由 | 変えるとき |
|---|---|---|---|
| D1 | 保存中も「AI にレビューしてもらう」は押せるままにする。保存中に押されたら、**保存が終わってから続けてレビューを頼む**。待っているあいだは、ボタンの下に `保存が終わったら、続けて AI のレビューを頼みます` を出す（`role="status"`）。 | 押した人のしたいこと（保存してレビュー）をそのまま行う。押しても何も起きない時間をなくす。 | `phase-editor.tsx` の `editorHandlers`・reducer・`PhaseEditorView` |
| D2 | 待っているレビューは 1 つだけ（保存中に何回押しても 1 回）。保存に失敗したら頼まずに捨て、保存の失敗の文だけを出す。保存が終わったときに、待っているあいだに書き足していたら頼まない。文は `保存しました。そのあと書き足した分を、先に保存してください`（`SAVED_BUT_CHANGED`。`保存しました` が消えて保存が失敗したように見えないよう。実装のあとのレビューで変えた）。 | 二重に頼まない・保存していない文をレビューしない、という今の決まりを変えない。 | 同上 |
| D3 | レビュー中は、今までどおり両方のボタンを `disabled` にする。 | `レビュー中…（30秒ほどかかることがあります）` が出ているので、何が起きているかは分かる。レビュー中の保存を受けると、レビューと版がずれる。 | 同上 |

作り方:
- `EditorRefs` に `reviewQueued: Ref<boolean>` を足す。`onReview` は `refs.busy.current` が立っていて、それが保存中のときだけ `reviewQueued` を立てて `{ type: "reviewQueued" }` を送る（レビュー中なら今までどおり何もしない）。保存中かどうかは `refs.busy` を `Ref<Busy>`（`"save" | "review" | null`）にして見分ける。
- `onSave` の `finally` で `busy` を戻したあと、`reviewQueued` が立っていて保存できていれば、下ろしてから `onReview()` を呼ぶ。保存できなかったら下ろすだけ。
- reducer の state に `reviewQueued: boolean` を足す（表示用）。`reviewQueued` で立て、`saveDone`・`saveError`・`reviewStart`・`reviewBlocked` で下ろす。
- レビューのボタンの `disabled` を `busy === "review"` に変える。保存のボタンは今までどおり `busy !== null`。

## 3. F2: 保存したのに「保存した版（0）まだ保存していません」が数秒残る

### 原因

上の「保存しました」は、書く欄（クライアント）が Server Action の返事を受けてすぐ出す。下の「保存した版」は、サーバーでページをもう一度描いた結果が届いてから変わる。この 2 つが届く時刻がちがう。

- `phase-editor.tsx:473` と `:215-223`: `saveArtifact` の返事（`{ ok: true, id }`）が来たらすぐ `保存しました`。
- `src/app/development/[phase]/page.tsx:46`・`:137-150`: 版の一覧と数は、サーバーで描くときに `loadMyDevelopment`（`src/app/development/load-development.ts:20-47`）で読んだ行から作る。
- `actions.ts:141-142`: 保存は `revalidatePath` を呼ぶので、同じ返事の流れの中でページを描き直して送る（`node_modules/next/dist/server/app-render/action-handler.js:948-983`）。ページは `force-dynamic`（`page.tsx:18`）で、描くたびにログインの確かめと Supabase の読み出しをする。
- クライアントは、Action の結果を **先に** 渡し（`node_modules/next/dist/esm/client/components/router-reducer/reducers/server-action-reducer.js:267` の `resolve(actionResult)`）、そのあとで描き直した木を transition の中で当てはめる（同 `:290-341`）。
- 上の小さなアプリでは、ページの描画を 2 秒にすると、「保存しました」から一覧の数が変わるまで約 2.9 秒かかった。本番の「数秒」と同じ形。

レビューのあとも同じ（`actions.ts:233-234`）。レビューを押すと「保存しました」は消えるので、残った「（0）」だけが目に入る。

### 決めたこと

| # | 決めたこと | 理由 | 変えるとき |
|---|---|---|---|
| D4 | ページ（サーバー）から、いま一覧に出ている最新の版の id（`status.latest?.id ?? null`）を `PhaseEditor` に `listedLatestId` として渡す。保存できた id がそれとちがうあいだは、ボタンの下に `下の「保存した版」に出るまで、数秒かかることがあります` を出す（`role="status"`、`meta`）。描き直しが届いて `listedLatestId` が保存した id になったら消す。 | 食い違って見える数秒に、何が起きているかを言う。`保存しました` は本当（DB には入っている）なので、待たせて隠すより正直。ページの作りを変えずに済む。 | `page.tsx`（渡す）と `phase-editor.tsx`（reducer に `listedLatestId`・`pendingListId`） |
| D5 | 15 秒たっても一覧に出なければ、文を `下の「保存した版」が変わらないときは、ページを開き直してください` に変える。 | 描き直しが失敗したまま待たせない。 | 同上（`LIST_SLOW_MS = 15_000`） |
| D6 | このお知らせは `message`（保存しました・エラー）とは別の欄に持ち、`message` のあとに出す。レビューを押しても消えない。 | F2 の報告のとおり、レビューの直後にも「（0）」が残るので、そこでも説明が要る。 | 同上 |

作り方:
- `PhaseEditorProps` に `listedLatestId: string | null` を足す。reducer の state に `listedLatestId`（props から）と `pendingListId: string | null`・`listSlow: boolean` を足す。
- `useEffect(() => dispatch({ type: "listed", id: listedLatestId }), [listedLatestId])`。`saveDone` は `result.id` を持つ。`saveDone` で `result.id !== state.listedLatestId` なら `pendingListId = result.id`。`listed` で `id === pendingListId` なら `pendingListId = null`・`listSlow = false`。順番が入れかわって描き直しが先に届いても、`listedLatestId` を先に覚えているので正しく消える。
- 同じ本文で保存したとき（`actions.ts:132` で今の最新の id が返る）は、`result.id === listedLatestId` なので何も出ない。
- `pendingListId` が立ったら `setTimeout(LIST_SLOW_MS)` で `listSlow` を立てる（effect の後始末で止める）。
- **レビュー中（D6b。実装のあとのレビューで足した）**: Next のルーターは Action を 1 つずつ進め、保存のあとの描き直しを当てはめる前にレビューを押すと、一覧が変わるのはふつうレビューが返ってから（`node_modules/next/dist/client/components/app-router-instance.js`・`use-action-queue.js`）。F1 の待ち（保存のあと続けてレビュー）ではこれがいつもの流れになり、レビュー（最長 30 秒）の途中で 15 秒の `LIST_SLOW`（開き直して）が出ると、待っているレビューを捨てさせてしまう。そこで、レビュー中は文を `下の「保存した版」に出るのは、レビューが終わってからになることがあります`（`LIST_AFTER_REVIEW`）にし、`LIST_SLOW` は出さない。15 秒の時計はレビュー中は止め、レビューが終わってから数え直す（`startListSlowTimer`、reducer の `reviewStart` で `listSlow` を下ろし、レビュー中の `listSlow` は無視する）。選ばなかった案: 一覧に出るまでレビューを待たせる（描き直しが届かないと、レビューがいつまでも始まらない。そのための逃げ道が要り、変える量が多い）。

選ばなかった案:
- 「保存した版」を、書く欄と状態を分け合うクライアントの部品にして、保存した版をすぐ足して見せる（楽観的な表示）: いちばん食い違いが無いが、ページの 2 つの節を 1 つのクライアントの入れ物で包み直すことになり、変える量が多い。D4 で足りなければ次に考える。
- 一覧に出るまで「保存しています…」を続ける: 保存の待ち時間が数秒のびて、F1 の「押せない時間」も長くなる。
- `useOptimistic`: 呼び出しの transition は Action の結果が来た時点で終わり、描き直しの前に元に戻るので、一瞬「（0）」に戻る。

## 4. F3: 文の途中の数字の欄が読みにくい／試作＋本番化が残り日数と合うか分からない

### 原因

- 書き込む所（○）は、ひな形の 1 行を ○ で切って、文と入力欄を横に並べている（`src/app/development/[phase]/structured-form.tsx:170-192`、`flex flex-wrap`）。タスク分解の `残り日数: ○ 日（試作 ○ 日 + 本番化 ○ 日）`（`content/phases/tasks.yaml:35`）は、`残り日数:` [ ] `日（試作` [ ] `日 + 本番化` [ ] `日）` と並び、どの欄が何の数か読みとりにくい。要件定義の見出し `画面（全部で ○ 画面）`（`content/phases/requirements.yaml:50`）も同じ。
- 数の合計を確かめる仕組みは無い（AI のレビューの基準「試作と本番化の両方が、残り日数に収まっている」でだけ見ている）。

### 決めたこと

| # | 決めたこと | 理由 | 変えるとき |
|---|---|---|---|
| D7 | 書き込む所は、**1 つの欄ごとに 1 行**にして縦に並べる: `{前の語} [欄] {後の語}`。前の語・後の語は、今の `blankAriaLabel` と同じ切り方（`structured.ts:118-126` の `WORD_SPLIT`）で取る。タスク分解は `残り日数 [ ] 日`／`試作 [ ] 日`／`本番化 [ ] 日`、要件定義は節の名前「画面」の下に `全部で [ ] 画面`。読み上げの名前（`aria-label`）は今のまま（`残り日数（日）` など。見える語を名前に含む）。 | 欄ごとに「何の数か」と「単位」がすぐ隣に並ぶ。ひな形・本文の形は変えない（見た目だけ）ので、保存した本文はそのまま開ける。 | `structured.ts` に純関数 `blankRows(pieces): { before: string; after: string }[]` を足し、`structured-form.tsx` の `blanksField` で使う |
| D8 | タスク分解の 3 つの数が全部数として読めたら、欄のすぐ下にひとこと出す（`meta`。1 字打つたびに読み上げないよう `aria-live` にはせず、3 つの欄の `aria-describedby` に結ぶ。実装のあとのレビューで変えた）: 合う → `試作と本番化で、合わせて {n} 日です。残り日数と合っています`／少ない → `試作と本番化で、合わせて {n} 日です。残り日数より {d} 日少ないので、{d} 日は予備になります`／多い → `試作と本番化で、合わせて {n} 日です。残り日数より {d} 日多いので、どちらかを減らしましょう`。読めない（空・数でない）ときは何も出さない。数字は全角も読む（`normalize("NFKC")`）。 | 足し算をする人の手間を減らす。止めはしない（保存もレビューもできる）。少ないのは基準の良い例（「3 日は予備にする」）どおりなので、責める言い方にしない。 | `structured.ts` に純関数 `daysNote(rows, values): string | null`。当てはめるのは、`blankRows` の前の語が順に `残り日数`・`試作`・`本番化` の欄だけ（今はタスク分解だけ）。ひな形の言葉を変えたら、このテストと一緒に直す |

しないこと: 残り日数を、プロフィールの終了日から自動で入れる。表の行数（日数）と残り日数を比べる（どちらも AI のレビューが見ている。§9）。

## 5. F4: 設計の「データ」の項目・例を複数行で書くと、1 つの箇条書きの続きになる

### 原因

- 設計の「データ」のまとまりは `- 項目:`・`- 例:` の **項目**（item）でできている（`content/phases/design.yaml:46-49`）。項目の欄は、2 行目からを空白 2 つの「続きの行」として組み立てる（`structured.ts:423-439`、親の設計書 §5.1 の「項目」の行）。Markdown では続きの行は同じ箇条書きの 1 つの段落になる。一覧の欄（`- ` の行ごとに 1 つ）とふるまいがちがう。
- 項目の欄には説明が無い（`structured-form.tsx:78-79` の `describe` は item に `help: null`）。一覧の欄には `1行に1つ書きます。…`（`LIST_HELP`）がある。

### 決めたこと

| # | 決めたこと | 理由 | 変えるとき |
|---|---|---|---|
| D9 | 項目の組み立て方を変える（**「1 行に 1 つ」を書く項目だけ**: 設計の `項目`・`例`、企画の `入力するもの`・`一覧にするもの`・`保存するもの`。`structured.ts` の `LIST_ITEM_LABELS`／`isListItem`。振り返りの `何が起きた？`・`何を試した？`・`どう乗り越えた？` は文で答える項目なので、今までどおり 2 行目からを続きの行にする。ひな形は変えないので名前をコードに書き、今のひな形の項目がどちらに入るかをテストで固める。実装のあとのレビューで絞った）: 空でない行が **1 行** なら今までどおり `- 名前: 行`（行の頭の `- `・`* `・`+ ` は 1 つ取る）。**2 行以上** なら `- 名前:` のあとに、行ごとに `  - 行`（頭の `- `・`* `・`+ ` は 1 つ取ってから付ける）。番号の行（`1. `）と空白で始まる行は、今までどおり頭に空白 2 つを付けてそのまま出す（入れ子・番号を残す）。 | 一覧の欄と同じく「1 行に 1 つ」が箇条書きになる。1 行の項目（企画の `入力するもの` など、多くの場合）は本文が 1 字も変わらない。 | `structured.ts` の `renderParts` の `case "item"` |
| D10 | 開くとき（`splitBody`）、「1 行に 1 つ」の項目（D9）の続きの行は、空白 2 つ（またはタブ 1 つ）を取ったあと、頭が `- `・`* `・`+ ` なら 1 つ取って欄の値にする。 | D9 で組み立てた本文を開くと、欄には自分が打った行だけが戻る（`- ` が増えない）。組み立て → 開く → 組み立て で 1 字も変わらない。 | `structured.ts` の `slotValue` の `case "item"`（または item の続きの行を足す所 `:801-805`） |
| D11 | 「1 行に 1 つ」の項目（D9）の欄に説明を付ける（文で書く項目には付けない）: `いくつかあるときは、1行に1つ書きます。行の頭の「-」は要りません`（`ITEM_HELP`）。`aria-describedby` で欄に結ぶ。 | 一覧の欄とそろえる。D9 で 1 行に 1 つが箇条書きになることを伝える。 | `structured-form.tsx` の `describe` |

前に保存した本文（後方互換）:
- 今までの形 `- 項目: 日付\n  時間` は、今までどおり欄に `日付` `時間` の 2 行で開く（続きの行の頭は `- ` ではないので D10 は何もしない）。欄を触るまでは本文を変えない（親の設計書 D6 の `formBody` が、保存版を分けて組み立て直したものと同じなら保存版の文字列そのものを返す）。欄を触って保存すると、D9 の形（`- 項目:\n  - 日付\n  - 時間`）になる。学習者の文（`learnerText`）は変わらない（`learnerText` は行の頭の記号を取って比べる。親の設計書 §8 の 7）。
- `- 項目:\n  - 日付\n  - 時間`（前に欄の行の頭に自分で `- ` を打った人の本文）は、欄に `日付` `時間` で開く（前は `- 日付` `- 時間`）。組み立てると同じ本文になる。
- 評価の問題集の例・崩した本文 200 通りの保証（親の設計書 §8）は、実装のあとで `tests/unit/phases/` の今のテストがそのまま通ることで確かめる。通らない例が出たら D9・D10 を見直す（例を書きかえて通さない）。
- 親の設計書 §5.1 の「項目」の行は、実装と同じ変更で書きかえる。

## 6. F5: 「AI に相談 今日あと 30 回」がレビューで減らない

### 原因（コードの上限）

レビューと相談は、別々に数えている。画面のどこにもそれが書かれていない。

- AI のレビュー: 1 日 20 回（`src/lib/development.ts:11` の `DAILY_REVIEW_LIMIT`）。今日の `artifact_reviews` の行を、企画〜振り返りの全部のフェーズを合わせて数える（受けられなかった行も入る。`actions.ts:176-178`）。画面には上限に当たったときの文（`actions.ts:34`）しか出ない。
- AI に相談: 1 日 30 回（`src/config/limits.ts:60` の `HINT_DAILY_LIMIT`）。今日の `ai_messages` の自分の質問を数える（`src/lib/hint/log.ts:24-42`）。企画などの相談と実装の画面の相談で分け合う。`今日あと N 回` はこの数（`src/app/development/project/hint-panel.tsx:425-427`）。

### 決めたこと

| # | 決めたこと | 理由 | 変えるとき |
|---|---|---|---|
| D12 | 保存とレビューのボタンの下に、いつも 1 行出す（`meta`）: `AI のレビューは、企画〜振り返りを合わせて1日20回までです。「AI に相談」の回数とは別に数えます`。「AI に相談」の無い振り返りでは、2 つ目の文を付けない（実装のあとのレビューで変えた）。20 はページから `reviewDailyLimit` として渡す（`reviewMax` と同じく、クライアントから `development.ts` を読まないため）。 | レビューを押す所で、上限と「相談とは別」が分かる。 | `page.tsx`・`phase-editor.tsx` |
| D13 | 企画などの画面の「AI に相談」の説明（`PHASE_HINT_COPY`）に 1 文足す: `相談の回数は、実装の画面の相談と合わせて1日30回です。AI のレビューでは減りません`。30 は `HINT_DAILY_LIMIT` から作る。実装の画面の説明（`HINT_COPY`）は変えない。 | 回数の数字のすぐ近くで、何が回数を減らすかを言う。 | `hint-panel.tsx` の `PHASE_HINT_COPY`（文は `src/lib/hint/messages.ts` に置く） |

しないこと: 今日のレビューの残りの回数を数えて出す（描き直しまで数がずれ、F2 と同じ食い違いが増えるため）。

## 7. F6: 振り返りの画面に「AI に相談」が無い

### 調べたこと

意図どおり。直さない。

- 「AI に相談」を企画などの画面に足したときに、対象を「実装の前のフェーズ（企画・要件定義・設計・タスク分解）」と決めている（コミット 8224e95「企画などのフェーズの画面に「AI に相談」を足す」、`page.tsx:134-135` の `!isRetro`）。サーバーも同じ 4 つしか受けない（`src/lib/hint/ask.ts:73`・`:108` の `CONSULT_PHASES = PRE_IMPLEMENTATION_PHASES`、`src/lib/content/phase.ts:12`）。
- 元の設計書: 振り返りは、自分の言葉で説明できるかをレビューの基準に入れる（`2026-12-03-codeship-design.md:399`「開発期の振り返りでも、自分の言葉で説明できるかをレビュー基準に入れる」、`2026-12-09-r4-implementation-design.md:95-97`）。振り返りに相談の欄を足すとは、どの設計書にも書いていない。
- 振り返りは、実装の画面の「AI に相談」の記録を思い出しながら書くもの（`retro.yaml` の「AI の使い方」の節）で、実装の画面の相談はそのまま使える。

記録として、この節を残す。画面の文は足さない（振り返りの画面は「AI に相談」がもともと無いだけで、迷わせる表示は無い）。

## 8. F7: 375px の幅を確かめていない

### 調べたこと

ログインと Supabase が要るページなので、本番では開けなかった。ただし、項目ごとの欄（`StructuredForm`）と版の一覧（`PhaseVersionList`）は、`src/lib` しか読まない部品なので、サーバー無しで描ける。Tailwind の CSS も `postcss` と `@tailwindcss/postcss`（どちらも入っている）で `src/app/globals.css` から 0.3 秒ほどで作れる（試して確かめた）。

CSS を読んで見つけた、はみ出しそうな所:
- まとまりの名前（`legend`、`structured-form.tsx:204`・`:317`）: 学習者が打った名前・表の「日」のセルがそのまま入る。英数字の長い 1 語（URL など）は折り返さないので、375px で横にはみ出す。
- ほかは大丈夫そう: 欄は `w-full min-w-0`（`structured-form.tsx:30`）、`fieldset` は `min-w-0`、ボタンの並びは `flex-wrap`、版の本文は `whitespace-pre-wrap break-words`（`version-list.tsx:30`）、書き込む所の欄は `width: 4em`。

### 決めたこと

| # | 決めたこと | 理由 | 変えるとき |
|---|---|---|---|
| D14 | `legend` に `max-w-full [overflow-wrap:anywhere]` を付ける（まとまり・表の行・節の legend）。 | 長い 1 語でも折り返す。 | `structured-form.tsx` |
| D15 | ブラウザの自動の確かめを足す（`tests/browser/structured-form-mobile.spec.ts`。`E2E_BASE_URL` は要らない）。5 つのフェーズのひな形を `parseTemplate` で読み、長い文（長い URL・長いまとまりの名前・長い表のセル）を入れた値で `StructuredForm` と `PhaseVersionList` を `react-dom/server` の `renderToStaticMarkup` で HTML にし、`globals.css` を Tailwind で作った CSS と一緒に `page.setContent` で開く。幅 375px・`hasTouch`（指で押す端末の 44px のボタンも込み）で、`document.documentElement.scrollWidth <= 375` と、どの見える要素も右端が 375px を超えないことを確かめる。 | ログインなしで、本物のブラウザの配置で確かめられる。ページ全体ではないが、横にはみ出しやすい所（欄・表・まとまり・版の本文）を含む。 | 同ファイル。CSS を作る所は `tests/helpers/tailwind-css.ts`（新）にまとめる |

`PhaseEditorView`（切りかえのボタン・保存とレビューのボタン）は、`actions.ts`（Server Action と Supabase）を読むので、この確かめには入れない。並びはどちらも `flex flex-wrap`（`phase-editor.tsx:288`・`:378`）で、ボタンの文は短い。375px の手での確かめは、次に Chrome の幅を変えられるときに行う（§9）。

## 9. テスト（足すもの）

`npx vitest run tests/unit` に足す:

`tests/unit/phase-editor.test.tsx` の `editorHandlers（ボタンの処理）`:
- `保存中にレビューを押すと、保存が終わってからレビューを1回だけ頼む`: `saveArtifact` を待たせて `onReview` を 2 回呼ぶ → `reviewArtifact` はまだ 0 回、送った action に `reviewQueued`。保存を返す → `reviewArtifact` が 1 回、action の順は `saveStart, reviewQueued, saveDone, reviewStart, reviewDone`。
- `保存に失敗したら、待っていたレビューは頼まない`: `saveArtifact` が `{ ok: false }` → `reviewArtifact` は 0 回、`reviewQueued` が下りる。
- `保存中に書き足したら、待っていたレビューは「保存しました。そのあと書き足した分を、先に保存してください」で断る`: 保存の返事の前に `refs.body` を変える → `reviewBlocked`（`SAVED_BUT_CHANGED`）、`reviewArtifact` は 0 回。
- `レビュー中にレビューを押しても、待ちにはしない`（今の「二重に頼まない」と同じく 1 回だけ）。

`tests/unit/phase-editor.test.tsx` の reducer と見た目:
- `保存中はレビューのボタンを押せ、保存のボタンは押せない`: `busy: "save"` で、レビューのボタンが `disabled` でない・保存のボタンが `disabled`。
- `保存のあとのレビューを待っているあいだは、そのことを知らせる`: `reviewQueued: true` で `保存が終わったら、続けて AI のレビューを頼みます` が `role="status"` で出る。
- `保存した版が一覧に出るまで、数秒かかることを知らせる`: `listedLatestId: "a"` の state に `saveDone`（id `"b"`）→ お知らせが出る。`listed`（`"b"`）→ 消える。
- `一覧の描き直しが先に届いても、お知らせは残らない`: `listed`（`"b"`）→ `saveDone`（`"b"`）→ 出ない。
- `同じ本文で保存したとき（最新の版の id が返る）は、お知らせを出さない`。
- `レビューを押しても、一覧のお知らせは消えない`: `pendingListId` があるときに `reviewStart` → 残る。
- `15秒たっても一覧に出なければ、開き直すように知らせる`（fake timers）。
- `レビューの回数の上限と、相談とは別に数えることを出す`: `AI のレビューは、企画〜振り返りを合わせて1日20回までです。「AI に相談」の回数とは別に数えます`。

`tests/unit/phases/`（`structured-assemble.test.ts`・`structured-open.test.ts`）:
- `項目: 1行ならこれまでどおり「- 名前: 行」`（企画の `入力するもの: 希望の日` が 1 字も変わらない）。
- `項目: 2行以上なら、行ごとに入れ子の箇条書き`: `日付\n時間` → `- 項目:\n  - 日付\n  - 時間`。
- `項目: 行の頭の「- 」は1つ取る・番号と字下げの行はそのまま`。
- `項目: 入れ子の箇条書きで組み立てた本文を開くと、欄には打った行だけが戻る`: `- 項目:\n  - 日付\n  - 時間` → 値 `日付\n時間`。
- `項目: 前の形（続きの行）の本文もそのまま開け、学習者の文は変わらない`: `- 項目: 日付\n  時間` → 値 `日付\n時間`、`learnerText` が同じ。
- 今の往復・評価の問題集・崩した本文 200 通りのテストが、変えずに通る。
- `blankRows: タスク分解は「残り日数／日」「試作／日」「本番化／日」、要件定義は「全部で／画面」`。
- `daysNote`: 合う（50 = 35 + 15）・少ない（50 と 30 + 15 → 5 日は予備）・多い（50 と 40 + 15 → 5 日多い）・全角数字（`５０`）・空や数でない所があれば null・タスク分解以外の書き込む所は null。

`tests/unit/structured-form.test.tsx`:
- `タスク分解: 書き込む所は1つずつ「前の語・欄・後の語」の行に並び、aria-label は今のまま`。
- `タスク分解: 3つの数が入ると、合計と残り日数の比べを欄の下に出す`。
- `項目の欄に「いくつかあるときは、1行に1つ書きます。…」の説明を aria-describedby で結ぶ`。
- `まとまりと表の行の legend は、長い1語でも折り返す`（`[overflow-wrap:anywhere]` のクラス）。

`tests/unit/hint/`（`PHASE_HINT_COPY`）:
- `企画などの相談の説明に、回数は実装の相談と合わせて1日30回で、レビューでは減らないことを書く`。実装の画面の `HINT_COPY` は変わらない。
- `tests/unit/wording-consistency.test.ts` が通る（「AI に相談」「AI のレビュー」の言い方をそろえる）。

ブラウザ（`npx playwright test tests/browser/structured-form-mobile.spec.ts --trace off`。サーバーもログインも要らない）:
- `375px の幅で、5つのフェーズの項目ごとの欄と版の一覧が横にはみ出さない`。

確かめのコマンド: `npx tsc --noEmit`・`npx vitest run tests/unit`・`npm run -s content:check`・`timeout 60 npx eslint <変えたファイル>`。

## 10. しないこと

- 保存とレビューを 1 つのボタン（「保存してレビュー」）にまとめる。保存していない変更があるときにレビューを押したら、自動で保存してからレビューする（今は `先に保存してください` で断る。押した時点の本文を確かめずに送らないため）。
- 「保存した版」「過去のレビュー」を、描き直しを待たずに書き足して見せる（§3 の選ばなかった案）。
- 今日のレビューの残りの回数を出す（§6）。
- 残り日数を終了日から自動で入れる・表の行数と残り日数を比べる・要件定義の画面の数と一覧の数を比べる（§4）。
- 振り返りに「AI に相談」を足す（§7）。
- ひな形・評価の問題集・DB・migration・環境変数の変更。
- 375px を本番のログインした画面で確かめること（手で、次に Chrome の幅を変えられるときに行う）。企画のレビューが 10 秒ほどかかったこと（AI の返事の時間。レビュー中の文で「30秒ほどかかることがあります」と伝えている）。

## 11. 変えるファイル（実装のとき）

- `src/app/development/[phase]/phase-editor.tsx`: D1〜D6・D12。
- `src/app/development/[phase]/page.tsx`: `listedLatestId`・`reviewDailyLimit` を渡す。
- `src/app/development/[phase]/structured-form.tsx`: D7・D8 の表示、D11、D14。
- `src/lib/phases/structured.ts`: `blankRows`・`daysNote`、D9・D10。
- `src/app/development/project/hint-panel.tsx`・`src/lib/hint/messages.ts`: D13。
- `docs/superpowers/specs/2026-12-14-dev-entry-structured-form-design.md`: §5.1 の「項目」の行を D9 に合わせる。
- テスト: §9 のとおり。`tests/browser/structured-form-mobile.spec.ts`・`tests/helpers/tailwind-css.ts`（新）。
- 直さない: `actions.ts`・`load-development.ts`・`version-list.tsx`・`review-view.tsx`・`phase-hint.tsx`・`content/**`・`supabase/**`。
