# 考察の AI 採点: あとに回した小さな点を直す（設計と計画）

日付: 2026-12-10 / 関係: `docs/superpowers/specs/2026-12-10-reflection-ai-grading-design.md`（以下「設計書」）/ DB は変えない（migration なし）

## 目的

設計書どおりに入れた考察の AI 採点の、残った 3 つのずれを直す。A＝学習者の画面が server の状態とずれる、B＝メンターが一度判定すると直せない（設計書 Goal 5「いつでも書きかえる」）、C＝1 日の上限が同時押しで超えうる（設計書 §8.2）。A・B・C は別のファイルを持つので、並べて作れる。

## A: 学習者の画面

持つファイル: `src/app/assignments/[id]/{submission-area,workspace,result-view,page}.tsx`、`src/app/api/submissions/[id]/reflection/route.ts`、`src/lib/submissions/client.ts`、`src/lib/screen-text.ts`、新しく `src/lib/submissions/retry-block.ts`・`src/lib/use-hydrated.ts`。テスト: `tests/unit/submissions/{client,reflection-route,retry-block}.test.ts`、`tests/unit/result-view.test.tsx`、`tests/unit/screen-text.test.tsx`。

### A1. 断られた再採点のあと、ボタンが残る

- いまの問題: `onRetry` は断られたとき（429・409・404）文を出すだけで、`history` の行は古いまま。ボタンはリロードまで出つづけ、押しても同じ理由で断られる。
- 直し方（いちばん小さく正しい形）: **画面の側で「このページではもう押せない」を覚える**。`router.refresh()` は使わない（`SubmissionArea` の `history` は `useState(initialHistory)` なので、server を読み直しても描き直されない）。
  1. route: 断ったときの本文を `{ message, reason }` にする（`reason: ReflectionRefusal`。UUID でない id も `"not_found"`）。`ReflectionRetryResponse` の型にも足す。文（`message`）と HTTP は今のまま。
  2. `client.ts`: `ReflectionRetryOutcome` の失敗を `{ ok: false; message; reason?: ReflectionRefusal }` にする。`reason` は知っている値のときだけ入れる（通信の失敗・401・500 は `reason` なし＝ボタンは残す）。
  3. 新しい純関数 `retryBlockAfter(reason, now): RetryBlock`（`src/lib/submissions/retry-block.ts`）。`RetryBlock = { until: number | null; waiting: boolean }`。
     - `daily_cap`・`row_cap`・`too_old`・`not_latest`・`not_found` → `{ until: null, waiting: false }`（このページではずっと出さない）
     - `cooldown` → `{ until: now + REFLECTION_AI_MINUTE_COOLDOWN_MS, waiting: false }`
     - `running` → `{ until: now + REFLECTION_AI_STALE_MS, waiting: true }`（古くなれば server も押せる状態になる）
  4. `submission-area.tsx`: `const [retryBlock, setRetryBlock] = useState<{ submissionId; until; waiting } | null>`。断られたら入れる。`until` があれば `setTimeout` で null に戻す。新しい提出・再採点の成功で null に戻す。その提出が止められている間は `ResultView` に `onRetry` を渡さない（`labelAi` の決まりで「押してください」の文も消える）。`waiting` のときは `retryWaiting` を渡す。断りの文（`retryError`）は今どおり出す。
  5. `result-view.tsx`: `retryWaiting?: boolean` を足す。true なら、ボタンの場所に `<p role="status">{REFLECTION_GRADING}</p>`（「採点しています…」）を出す。
- テスト: `retry-block.test.ts`（7 つの理由の表）。`client.test.ts`（`reason` を読む・知らない値は捨てる）。`reflection-route.test.ts`（各理由の本文に `reason`）。`result-view.test.tsx`（`retryWaiting` で「採点しています…」が出てボタンが無い）。

### A2. AI を呼ばない提出でも「採点しています…」

- いまの問題: `workspace.tsx` の提出ボタンは送っている間いつも `REFLECTION_GRADING`。
- 直し方: `screen-text.ts` に `SUBMITTING = "提出しています…"` と純関数 `submittingLabel(hasAiCriterion: boolean, reflection: string)` を足す（ai 基準があり、考察が空白だけでないときだけ `REFLECTION_GRADING`、ほかは `SUBMITTING`）。`page.tsx` が `hasAiCriterion={assignment.criteria.some((c) => c.check.type === "ai")}` を `SubmissionArea` → `Workspace` に渡す。ボタンは `submitting ? submittingLabel(hasAiCriterion, reflection) : "提出"`。前の提出の判定を写す場合（設計書 §8.3）は画面から分からないので「採点しています…」のままでよい。
- テスト: `screen-text.test.tsx` に `submittingLabel` の 3 通り。`tests/unit/mobile/submission-history-reveal.test.tsx` など `SubmissionArea`/`Workspace` を描くテストに新しい prop を足す。

### A3. `result-view.tsx` の時刻で、SSR と CSR がずれうる

- いまの問題: `useState(() => initialNow ?? new Date())` で、server と browser が違う時刻で状態（70 秒・60 秒の境目）を決めうる。今の学習者の画面は最初に何も選ばないので表に出にくいが、描き方が変わればすぐ hydration のずれになる。
- 直し方: `src/lib/use-hydrated.ts` に `useHydrated()`（`useSyncExternalStore(noop, () => true, () => false)`。`code-editor.tsx` と同じ形。effect の中で setState しない）。`ResultView` は `initialNow` が無く、まだ hydrate していない間は `ai = undefined`（今の「メンターが読む」文・ボタンなし）で描き、hydrate のあとに `now` で決める。
- テスト: `result-view.test.tsx` に、`renderToString`（`now` なし）では再採点のボタンと「押してください」の文が出ないこと。今の `now` を渡すテストはそのまま通る。

### A4. 「読み込み直して」の書き方

- 決めたこと: **「読みこみ直して」にそろえる**（コードは今のまま）。`tests/unit/wording-consistency.test.ts` が学習者の画面で「読み込み直」を禁じており、route もすでに「読みこみ直して」。設計書 §4.3 の表の 2 か所を「読みこみ直して」に直した（この計画のコミットで済み）。
- メンターの画面（`src/app/mentor/learners/[id]/actions.ts` の 3 つの文）も「読みこみ直して」にそろえる。これは B が持つ（同じファイルを A が触らないため）。

## B: メンターの書き直し

持つファイル: `src/lib/mentor.ts`（`showJudgeForm` だけ）、`src/app/mentor/learners/[id]/{page.tsx,judge-form.tsx,actions.ts}`、`src/lib/submissions/history.ts`（直すところがあれば）。テスト: `tests/unit/mentor.test.ts`、`tests/unit/mentor-judge-form.test.tsx`、`tests/unit/submissions/history.test.ts`、`tests/unit/mentor-judge-action.test.ts`（通ることを確かめる）。

- いまの問題: `showJudgeForm` が `by: "mentor"` で false を返し、一度判定・確認するとフォームが消える。
- 直し方:
  1. `showJudgeForm(j) = j.status === "pending" || j.by !== undefined`（`by` の無い ✓／✗ はプログラムの判定なので今どおり出さない）。
  2. `JudgeFormCurrent` に `mentorNote`・`aiVerdict` を足し、`page.tsx` から渡す。`by: "mentor"` のとき: 見出し「メンターの判定を直す」、「今の判定: 合っている（メンター）」、`aiVerdict` があれば「AI の判定: 合っていない」（meta）。ひとことの textarea は `current.mentorNote ?? ""` で埋めて出す（`applyMentorJudgment` は空のとき `mentorNote` を消すので、埋めないと押すだけで消える）。今の判定のボタンに `aria-pressed`。
  3. 保存できたら `role="status"` で「判定を保存しました」（フォームは消えなくなるので）。
  4. `applyMentorJudgment` はもう `by: "mentor"` から `before.aiVerdict` と `note ?? aiNote` を引きつぐ（Task 3 の形）。直すのはテストで固定する分だけ。`judgeCriterion` の `requireMentor`・入力の検証・点の計算し直しは変えない。
  5. `actions.ts` の 3 つの文を「読みこみ直して」に（A4）。
- テスト: `showJudgeForm`（mentor → true、`by` なしの ✓ → false）。`history.test.ts`: AI ✗ → メンター ✓（note が aiNote へ）→ メンター ✗（aiNote が note へ戻る、`aiVerdict: "violated"` のまま）→ 点と `status` が毎回計算し直される。`rule` → メンター → メンターで `aiVerdict` が付かない。`mentor-judge-form.test.tsx`: mentor の行で見出し・埋めたひとこと・AI の判定の行。

## C: 1 日の上限の同時押し

持つファイル: `src/lib/grading/reflection-service.ts`、`src/lib/grading/ai-tries.ts`。テスト: `tests/unit/grading/{reflection-service,ai-tries}.test.ts`。`handle.ts` は変えない。

- いまの問題: 数える（`countReflectionAiToday`）のが予約の書き込みより前なので、同時の 2 つが両方「上限の 1 つ手前」を読んで両方 AI を呼べる。
- 直し方（**予約のあとに数え直す**。migration なし）:
  1. `gradeReflection` で、予約がある状態（`ownReservation`＝insert の予約、または retry で予約を書けたあと）になったら、`judgeAndWrite` の前に `recheckDailyCap(deps, row, judgments, targetIds, guards, now)` を呼ぶ。数えは自分の予約を**含む**ので、`mine > REFLECTION_AI_DAILY_LIMIT_PER_USER || all > REFLECTION_AI_DAILY_LIMIT_ALL`（`>=` ではない）のときだけ下がる。
  2. 下がるとき: 予約の `running` を `daily_cap` に置きかえ（新しい `ai-tries.ts` の `cancelReservation(tries, result)`＝最後の `running` を消してから `appendTry`。数えない結果は最後の 1 件だけ、の決まりを守る。`withAiCancel(judgments, ids, result)` で `aiRev` を 1 増やす）、今の `guards` で比べて書く。Groq は呼ばない。負けたら `reloadDone`。
  3. 戻り値: `submit` → `done`（書いた行。`reflectionAi.kind === "day"`）。`handle.ts` は `done` をそのまま返すので変えなくてよい。`retry` → `refused: "daily_cap"`（今の上限の断りと同じ 429 と文）。
  4. 数え直しが投げたら、console.error して AI を呼ぶ（前の確かめは通っている。予約を残したまま止めない）。
  5. 2 つが同時に数え直すと両方下がることがある。安全な側なので受け入れる。
- テスト（偽の deps。`countReflectionAiToday` は偽の行の表から `countAiTriesToday` で数える）:
  - 1 つだけ: 今日 7 回（1 人 8 回の 1 つ手前）→ 予約して数え直すと 8 → `judge` を 1 回呼ぶ（境目で止めない）。submit・retry の両方。
  - 2 つ同時: 2 つの課題の最新の提出、今日 7 回。前の数えを待ち合わせで両方先に終わらせてから予約させる → `judge` は多くて 1 回。下がった側は `daily_cap`（数えない）が残り、`running` は残らない。
  - 全員の上限（19 → 20）でも同じ。数え直しが投げても `judge` を呼ぶ。`cancelReservation` の単体テスト。
- 設計書 §8.2 への補足（このコミットで設計書にも 1 行足した）: 「予約のあとにもう一度数え、自分の予約を含めて上限を超えていれば、予約を `daily_cap` に変えて AI を呼ばない。同時の 2 つが両方下がることはある」。

## やらないこと

- DB の migration、rpc、ロック用の表（C は数え直しだけ）。
- 学習者の画面で server を読み直す仕組み（ポーリング・`router.refresh()`）。A1 は断りの理由だけで決める。
- メンターの書き込みを比べて書く形にすること（設計書 §9.3 のまま）。メンターの判定を「AI の判定に戻す」ボタン。
- 「前の判定を写す」提出を画面で見分けて「提出しています…」にすること。

## 確かめ方

- `npx tsc --noEmit`
- `npx vitest run tests/unit/grading tests/unit/submissions tests/unit/result-view.test.tsx tests/unit/result-view-timer.test.tsx tests/unit/screen-text.test.tsx tests/unit/mentor.test.ts tests/unit/mentor-judge-form.test.tsx tests/unit/mentor-judge-action.test.ts tests/unit/mobile tests/unit/workspace-initial-tab.test.tsx tests/unit/wording-consistency.test.ts`
- `npm run -s content:check`
- 変えたファイルだけ `timeout 60 npx eslint <files>`（全体の eslint は回さない）。
- route と client/server の境目を触る A は、先に `node_modules/next/dist/docs/` の route handler の頁を読む。本物の Groq は呼ばない。
