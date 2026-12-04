# 計画6b: 実行の仕組み（操作の台本・localStorage の代わり・送ったあとの出力） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 3週目の課題（6c で足す js-09・js-10・mini-03）を、ボタンを押したあとと読み込み直したあとの**動き**で採点できるようにする。あわせて、`allow-scripts` だけの iframe で `localStorage` が使え、押したあとの `console.log` が出力欄に出るようにする。12/20 ごろまでに `main` に入れる。

**Architecture:**
- 課題ファイルに任意の `run_steps`（`fill`・`click`・`reload`）を足す。**提出のときの実行だけ**が台本どおりに操作し、最後の iframe の `logs`・`bodyText` と、全部の iframe の `errors` を、今と同じ形の `RunResult` で送る。サーバー・採点・DB は変えない。
- iframe の中の `localStorage` を、メモリ上の代わりに差し替える。中身の持ち主は親のページ。課題画面の「実行」は親の本物の `localStorage`（ユーザーと課題ごとのキー1つ）に残し、採点の実行はいつも空から始め、解説の「動かしてみる」は例ごとのメモリにだけ持つ。
- 親と iframe のやりとりはすべて `postMessage`。iframe→親は今と同じく `event.source` と `runId` で確かめ、親→iframe の手は `runId` を持たず、iframe 側が `event.source === parent` で確かめる。
- 最初に、今のコードで1〜2週目の全課題の採点結果を「基準線」として固定し（Task 1）、以後のすべての Task がそれを変えないことをテストで確かめる。変えてよいのは C5 の `.Row` の2件だけ（Task 2）。

**Tech Stack:** Next.js 16.5 App Router、React 19.3、TypeScript、zod 4、node-html-parser、Vitest、Playwright（Chromium は入っている）、esbuild、tsx。新しい npm 依存なし。

**Spec:** `docs/superpowers/specs/2026-12-04-week2-3-lessons-design.md`。この計画の範囲は §7 の2（計画6b）: §3.1 の B1・B3・B4、§5.1.1〜§5.1.6、§8 の1〜3、§9 の9〜14。使い方の見本は §5.3 の js-09・js-10・mini-03 の台本。あわせて `docs/superpowers/notes/2026-12-04-grader-blind-spots.md` の C5（と C6）の `.Row` の小文字化を直す。

**作業場所:** worktree `/home/user/codeship-w23`、ブランチ `plan-6b`（`main` a4a355b から）。`/home/user/codeship` は触らない（AI 学習者の試験が動いている）。

## Global Constraints

- iframe の `sandbox` は **ちょうど `allow-scripts`**。`allow-same-origin`・`allow-forms`・`allow-modals` は付けない。新しく iframe を作るところ（`reload` を含む）すべてでテストする。
- 運用費0円。DB・SQL の変更なし。Yuki が手で実行する作業なし。新しい npm 依存なし。`SUPABASE_SECRET_KEY` はサーバーだけ（この計画はサーバーのコードに触れない）。
- `RunResult` の形（`logs`・`errors`・`bodyText`・`timedOut`・`dom?`）を変えない。`src/lib/submissions/**`・`src/lib/grading/checks.ts`・`grade.ts` は変えない。サーバーが受け取るものは増えない。
- **1〜2週目（`day <= 10`）の課題の採点は、今とまったく同じ**。Task 1 の基準線のテストが、毎 Task の終わりに通ること。基準線のファイルを変えてよいのは Task 2 の2件だけ。
- 3週目の教材（解説・課題・保存庫）は足さない（6c）。`content/assignments/` に `run_steps` を書かない。台本を試す課題は、テスト専用の `tests/fixtures/assignments/test-steps-storage.yaml` だけ。
- 上限と時間（spec §5.1・§9 の11）は `src/config/limits.ts` に置き、値はこのとおり:
  - `RUN_STEPS_MAX = 20`、`RUN_STEPS_MAX_RELOADS = 3`、`RUN_STEP_VALUE_MAX_CHARS = 200`
  - `RUN_STEPS_TIMEOUT_MS = 10_000`（台本のある実行の全体）、`RUN_STEP_SETTLE_MS = 50`（各手のあと）、`RUN_STEPS_FINAL_WAIT_MS = 300`（最後の手のあと）
  - `RUN_LOG_FLUSH_MS = 100`（送ったあとの出力をまとめる間隔）
  - `SANDBOX_STORAGE_MAX_CHARS = 100_000`（キーと値の文字数の合計）、`SANDBOX_STORAGE_MAX_KEYS = 200`
- メッセージの種類（文字列はこのとおり）: `codeship:run-result`（今のまま）、`codeship:run-log`、`codeship:storage`、`codeship:run-step`、`codeship:step-done`、`codeship:collect`、`codeship:run-snapshot`。
- 決まった文（このとおり使う）:
  - 要素が無い: ``自動の操作: `${selector}` が見つかりませんでした``（spec §5.1.1）
  - 入力欄でない（この計画の決定）: ``自動の操作: `${selector}` は入力欄ではありませんでした``
  - 提出の結果の上: `採点のために、自動で入力してボタンを押しました`
  - ボタン: `保存したデータを消す`
- 本物の `localStorage` に書くのは、課題画面の「実行」の、キー `codeship:sandbox-storage:<ユーザーid>:<課題id>` の1つだけ。読み書きは必ず try/catch。
- Next.js 16 は学習データと違う。`src/app/**` を変える Task（Task 8・9）は、先に `node_modules/next/dist/docs/app/api-reference/directives/use-client.md`、`app/getting-started/server-and-client-components.md`、`app/guides/preventing-flash-before-hydration.md`（「Syncing with React state」と「When to use other approaches」）、`messages/react-hydration-error.md` を読む。要点: クライアント部品の props は直列化できる値だけ（`RunStep[]` と文字列は可、関数は不可）。ブラウザだけの値（本物の `localStorage`）を描画で読むときは、`useSyncExternalStore` にサーバー用の値（`false`）を渡し、hydration を合わせる（`src/lib/use-lesson-read.ts` と同じ形）。
- 学習者向けの文は、やさしい日本語の です・ます体。
- Playwright は必ず `--trace off`。`playwright install` はしない。
- コミット: `feat:`・`fix:`・`test:` で始め、日本語で書く。push しない。

## 確かめのコマンド

各 Task の終わりに、次をすべて通す。

| コマンド | 通ったときの出力 |
|---|---|
| `npm run typecheck` | エラー0 |
| `npm run lint` | エラー0 |
| `npx vitest run` | すべて PASS |
| `npm run content:check` | 終了コード0 |
| `npx playwright test --trace off` | すべて PASS（`grading-baseline.spec.ts`・`solutions.spec.ts`・`mistakes.spec.ts` を含む） |
| `npm run mistakes:stats -- --strict` | 終了コード0 |

## Review Focus

1. **学習者のクリックの処理が例外を投げる、または無限ループになる。** 期待: エラーは `errors` に入り、手の完了は返り、台本は次の手に進む。全体が時間切れにならない（ループガードはタスクごとにかかる）。→ Task 6 の runner.spec に「click の処理の例外と無限ループ」を足す。
2. **保存や描き直しを `setTimeout(…, 0)` や `Promise` のあとで行うコード。** 期待: 各手のあとの 50ms と、`reload` の前の `collect` の順番（同じ iframe からのメッセージは順に届く）で、保存が次の iframe に渡る。→ Task 7 の「click の0ms あとの setItem も reload で残る」。
3. **前の実行が残した壊れた中身や大きすぎる中身**（学習者が `setItem("expenses", expenses)` で `"[object Object]"` を保存した、上限ぎりぎりの中身、別のタブで書き換えた JSON）。期待: 親は壊れた・上限を超えた中身を捨てて空から始める。壊れていないが学習者のコードが読めない中身（`"[object Object]"`）は渡し、「保存したデータを消す」で戻せる。→ Task 3（親が受け取らない中身）と Task 8（`readSandboxStorage` の壊れた JSON・上限超え・形ちがい）。
4. **台本の途中で、同じ箱に別の実行が始まる、または止められる**（画面を離れる、停止）。期待: 古い台本は `timedOut: true` で終わり、古い手のメッセージが新しい iframe に届かない。→ Task 7 の「台本の途中で新しい実行を始めると、古い方は timedOut で終わる」。
5. **同じブラウザの別の学習者、別の課題。** 期待: 中身はユーザーと課題ごとのキーに分かれ、ほかの人・ほかの課題の「実行」には出ない。→ Task 8 の `sandboxStorageKey` のテスト。

## この計画で決めたこと（spec が決めていないところ）

1. 「1〜2週目の採点は今と同じ」と C5 の直しがぶつかる。基準線を固定し、変えてよいのは `.Row` の保存庫の2件だけとする（Task 2。2件は `misconception` に付け直す）。
2. `fill` の相手が入力欄（`input`・`textarea`・`select`）でないときは、要素が無いときと同じく文を `errors` に入れ、残りの手を飛ばす。
3. セレクタが「両方で読める」かは、node-html-parser を `content:check`（スキーマ）で、`document.querySelector` を Playwright のテストで確かめる。
4. `reload` のあとの iframe には probes を渡さない（`dom` は最初の iframe のものだけ使うので）。
5. 代わりの `localStorage` は、本物と同じく引数が足りないと `TypeError` を投げる。`key(n)` は入れた順。
6. 課題画面の中身が空になったら、本物の `localStorage` のキーを消す（「保存したデータを消す」が消えるように）。「保存したデータを消す」は、今の実行結果の iframe を止めてから消す（古いページが書き戻さないように）。
7. 送ったあとの出力は、提出に送る `run` に混ぜない。表示は `logs` 全部のあとに `errors` 全部。
8. 台本の説明は、課題に `run_steps` があれば、どの提出の結果を出すときも出す。
9. 解説の例の「元に戻す」は、コードだけを戻し、中身は残す。
10. テスト専用の課題は `tests/fixtures/assignments/` に置き、アプリにも `content:check` にも出さない。
11. `scripts/sim/browser.ts` の直しはこのブランチの最後の Task に入れる。試験は別の checkout で動いているので影響せず、マージを試験のあとにする。

---

## File Structure

| ファイル | 受け持ち |
|---|---|
| `tests/helpers/grading-baseline.ts`（新） | 1〜2週目の全件（模範解答と保存庫）を Chromium で動かして採点し、記録を作る。 |
| `scripts/grading-baseline.ts`（新） | 基準線のファイルを書く（Task 1 で1回だけ）。 |
| `tests/fixtures/grading-baseline.json`（新） | 基準線。 |
| `tests/browser/grading-baseline.spec.ts`（新） | 今の採点が基準線と同じかを確かめる。 |
| `src/config/limits.ts` | 上限と時間。 |
| `src/lib/runner/steps.ts`（新） | `RunStep` の型、手のメッセージの種類、決まった文を作る関数。 |
| `src/lib/runner/sandbox-storage.ts`（新） | `SandboxStorage` の型と、親が受け取ってよい中身かの判定。 |
| `src/lib/runner/srcdoc.ts` | iframe の中: `localStorage`・`sessionStorage` の代わり、送ったあとの出力、手と `collect` の受け取り、セレクタの正規化（C5）。 |
| `src/lib/runner/run-in-iframe.ts` | 1つの iframe の実行（`IframeRun`）。中身・送ったあとの出力・手・`collect`。 |
| `src/lib/runner/run-steps.ts`（新） | 台本どおりに iframe を進め、1つの `RunResult` にまとめる。 |
| `src/lib/runner/run-submission.ts`（新） | 提出のときの実行（台本があれば台本、いつも空の箱）。課題画面とテストとシミュレーターが共通で使う。 |
| `src/lib/runner/sandbox-storage-persist.ts`（新） | 課題画面の「実行」の中身を、本物の `localStorage` に読み書きする。 |
| `src/lib/use-sandbox-storage.ts`（新） | その React フック（`useSyncExternalStore`）。 |
| `src/lib/content/schema.ts` | `run_steps` の検証と変換。`Assignment.runSteps?`。 |
| `src/lib/screen-text.ts` | 台本の日本語の説明。 |
| `src/app/assignments/[id]/{page,submission-area,workspace,result-view}.tsx` | 提出の実行の切り替え、「保存したデータを消す」、送ったあとの出力、台本の説明。 |
| `src/lib/runner/run-try-example.ts`、`src/app/lessons/_components/try-example.tsx` | 解説の例: 例ごとのメモリの中身と、送ったあとの出力。 |
| `tests/helpers/browser-runner.ts`、`tests/browser/{solutions,mistakes}.spec.ts`、`scripts/sim/browser.ts` | `runSteps` を渡す。 |
| `tests/fixtures/assignments/test-steps-storage.yaml`（新）、`tests/browser/run-steps-fixture.spec.ts`（新） | テスト専用の課題で、台本と保存を通しで確かめる。 |

---

### Task 1: 1〜2週目の採点の基準線を固定する

今のコード（a4a355b）のままで、1〜2週目の採点結果を記録する。**実行の仕組みに手を入れる前に**コミットする。

**Files:**
- Create: `tests/helpers/grading-baseline.ts`、`scripts/grading-baseline.ts`、`tests/fixtures/grading-baseline.json`、`tests/browser/grading-baseline.spec.ts`
- Modify: `package.json`（scripts に `"grading:baseline": "tsx scripts/grading-baseline.ts"`）

**Interfaces:**
- Produces（`tests/helpers/grading-baseline.ts`）:
  ```ts
  export const BASELINE_MAX_DAY = 10;
  export const BASELINE_PATH: string; // tests/fixtures/grading-baseline.json
  export interface BaselineCase { key: string; assignment: Assignment; files: { html: string; css: string; js: string }; reflection: string }
  export interface BaselineRecord {
    score: number;
    status: "graded" | "partial";
    judgments: Record<string, { status: CheckStatus; note?: string }>;
    /** sha256(JSON.stringify({ logs, errors, bodyText: normalizeBodyText(bodyText), timedOut, dom })) の先頭16文字 */
    run: string;
  }
  export function baselineCases(): BaselineCase[];            // day <= 10 の課題の模範解答（key `${id}/solution`）と保存庫の全件（key `${id}/${entryId}`）、key の順
  export async function recordFor(page: Page, c: BaselineCase): Promise<BaselineRecord>; // runFiles(page, files, probesFor(a)) → gradeSubmission
  ```
- Later tasks: Task 6 で `runFiles` に `runSteps` が増えても、`recordFor` は `assignment.runSteps ?? null` を渡すだけにする（1〜2週目は台本なし）。

- [ ] **Step 1: テストを書く。** `tests/browser/grading-baseline.spec.ts`:
  ```ts
  test("基準線に 1〜2週目の全件がある（多くも少なくもない）", () => {
    expect(Object.keys(readBaseline()).sort()).toEqual(baselineCases().map((c) => c.key).sort());
  });
  for (const id of assignmentIds) {           // day <= 10 の課題ごとに1テスト（並列に流すため）
    test(`${id}: 採点が基準線と同じ`, async ({ page }) => {
      test.setTimeout(120_000);
      await setupRunnerPage(page);
      for (const c of baselineCases().filter((c) => c.assignment.id === id)) {
        expect(await recordFor(page, c), c.key).toEqual(readBaseline()[c.key]);
      }
    });
  }
  ```
- [ ] **Step 2:** `npx playwright test tests/browser/grading-baseline.spec.ts --trace off` → FAIL（基準線のファイルが無い）。
- [ ] **Step 3: `tests/helpers/grading-baseline.ts` と `scripts/grading-baseline.ts` を書く。** 本文は `withSimBrowser` と同じく `chromium.launch()` → `setupRunnerPage` → 全件を順に `recordFor` → key の順に並べた JSON（2つの空白で字下げ、最後に改行）を書く。`note` は判定に無ければ項目ごと省く。
- [ ] **Step 4:** `npm run grading:baseline` を1回だけ動かし、`tests/fixtures/grading-baseline.json` を作る。件数が「14課題の模範解答14件 + 保存庫の全件」と合うことを `content:check` の出力と見比べる。
- [ ] **Step 5:** `npx playwright test tests/browser/grading-baseline.spec.ts --trace off` → PASS。続けて確かめのコマンドをすべて通す。
- [ ] **Step 6:** コミット `test: 1〜2週目の採点の基準線を固定する`。

### Task 2: CSS のセレクタの class と id を小文字にしない（C5）

**Files:**
- Modify: `src/lib/runner/srcdoc.ts`（`normSelector`）、`content/mistakes/css-03-layout.yaml`、`content/mistakes/mini-02-shift.yaml`、`tests/fixtures/grading-baseline.json`、`docs/superpowers/notes/2026-12-04-grader-blind-spots.md`
- Test: `tests/browser/runner.spec.ts`

**Interfaces:**
- Consumes: Task 1 の基準線。
- Produces: なし（iframe の中の関数だけ）。

- [ ] **Step 1: テストを書く。** runner.spec.ts に `test.describe("CSS のセレクタの大文字と小文字")`。`runInPage(page, files({ html, css }), "t", probes)` の `dom.cssDecls` の値を見る。HTML はどれも `<div class="row" id="main"><input type="number"></div><ul><li>a</li></ul><h1>x</h1>`:

  | CSS | probe（selector, property） | 期待する値 |
  |---|---|---|
  | `.Row { display: flex; }` | `.row`, `display` | `""` |
  | `#Main { color: red; }` | `#main`, `color` | `""` |
  | `H1 { color: red; }` | `h1`, `color` | `"red"`（C3 のまま） |
  | `DIV.row { color: red; }` | `div.row`, `color` | `"red"` |
  | `INPUT[TYPE="number"] { color: red; }` | `input[type="number"]`, `color` | `"red"` |
  | `LI:First-Child { color: red; }` | `li:first-child`, `color` | `"red"` |
  | `.row { display: flex; }` | `.row`, `display` | `"flex"` |

- [ ] **Step 2:** `npx playwright test tests/browser/runner.spec.ts --trace off -g "大文字と小文字"` → `.Row` と `#Main` の2件が FAIL。
- [ ] **Step 3: `normSelector` を直す。** 空白の扱いは今のまま。小文字にするのは、型セレクタ（タグ名）・疑似クラスの名前・`[ ]` の中の属性名だけ。そのまま残すのは、`.` と `#` のすぐあとの名前、`[ ]` の中の `=` などの比べる記号より後ろ（属性の値）、引用符の中、`\` のすぐあとの1文字。文字を1つずつ読む小さな状態機械で書き、今と同じく取っておいた `apply`・`toLowerCase` を使う（学習者のコードが `String.prototype` を書き換えても動くように）。
- [ ] **Step 4:** Step 2 のコマンド → PASS。
- [ ] **Step 5: 保存庫の2件を直す。** css-03 の `blind-capital-row-class` と mini-02 の `blind-capital-row-selector` を、id `misconception-capital-row-selector`、`type: misconception`、`hits: [row-display]` に変え、`explain` を「CSS の class の名前は、大文字と小文字を区別します。`.Row` は `class="row"` に届かないので、HTML と同じ `.row` と書きましょう。」の趣旨に書き直す。`npm run mistakes:verify` → PASS。
- [ ] **Step 6: 基準線を2件だけ直す。** `tests/fixtures/grading-baseline.json` の上の2つの key を新しい id に変え、`recordFor` の今の結果に書き換える。`git diff tests/fixtures/grading-baseline.json` に、この2件のほかの変更が無いことを確かめる。
- [ ] **Step 7:** 見落とし一覧の C5 の `row-display` の項と C6 の `blind-capital-row-selector` の項の後ろに「計画6bの結果: 直した（Task 2）。class と id の名前は小文字にしない。`.Row` は `row-display` で減点される」を足す。
- [ ] **Step 8:** 確かめのコマンドをすべて通す。コミット `fix: CSS のセレクタの class と id を小文字にしない（C5）`。

### Task 3: `localStorage` と `sessionStorage` の代わり

**Files:**
- Create: `src/lib/runner/sandbox-storage.ts`
- Modify: `src/config/limits.ts`、`src/lib/runner/srcdoc.ts`、`src/lib/runner/run-in-iframe.ts`
- Test: `tests/unit/runner/sandbox-storage.test.ts`（新）、`tests/unit/runner/srcdoc.test.ts`、`tests/browser/runner.spec.ts`

**Interfaces:**
- Produces（`src/lib/runner/sandbox-storage.ts`）:
  ```ts
  export type SandboxStorage = Record<string, string>;
  /** ふつうのオブジェクト（プロトタイプが Object.prototype か null）で、値がすべて文字列で、キーが SANDBOX_STORAGE_MAX_KEYS 個以下、キーと値の文字数の合計が SANDBOX_STORAGE_MAX_CHARS 以下 */
  export function isSandboxStorage(v: unknown): v is SandboxStorage;
  ```
- Produces（`srcdoc.ts`）: `export const STORAGE_MESSAGE = "codeship:storage"`。`buildSrcdoc(files, runId, probes?: DomProbes | null, storage?: SandboxStorage)`。iframe→親 `{ type: STORAGE_MESSAGE, runId, items: SandboxStorage }`（中身を変えるたびに全体）。
- Produces（`run-in-iframe.ts`）:
  ```ts
  export type Files = { html: string; css: string; js: string };
  export interface RunOptions {
    timeoutMs?: number;
    probes?: DomProbes | null;
    /** iframe の localStorage の最初の中身。無ければ空 */
    storage?: SandboxStorage;
    /** 受け取ってよい中身が届くたびに呼ぶ */
    onStorage?: (items: SandboxStorage) => void;
  }
  export interface IframeRun {
    result: Promise<RunResult>;
    stop: () => void;
    /** 最後に受け取った中身（まだ無ければ opts.storage ?? {}）の写し */
    storage: () => SandboxStorage;
  }
  export function runInIframe(container: HTMLElement, files: Files, opts?: RunOptions): IframeRun;
  ```
  メッセージの受け取りは、最初の結果のあとも続ける。やめるのは `stop()` と、同じ container で次の実行が始まったとき（`activeRuns`）。最初の結果の時間切れ（`timeoutMs`）の扱いは今のまま。

- [ ] **Step 1: 単体テストを書く。** `sandbox-storage.test.ts`: `isSandboxStorage` が `{}`・`{ a: "1" }`・`Object.create(null)` に値を入れたものを通し、`null`・配列・`{ a: 1 }`・`new Map()`・キー201個・合計100,001字を落とす。`srcdoc.test.ts`: `buildSrcdoc(files, "r", null, { k: "</script><script>x()</script>" })` の出力に `</script><script>x()` が無い（`<` は `<`）。
- [ ] **Step 2: ブラウザのテストを書く。** runner.spec.ts の `test.describe("localStorage の代わり")`（`loadRunner` で `runInIframe` を使い、`onStorage` の呼び出しを配列に集める）:
  - 「setItem・getItem・removeItem・clear・key・length が使える」: `setItem("a", 1)` のあと `getItem("a") === "1"`、`length === 1`、`key(0) === "a"`、`key(5) === null`、`removeItem` と `clear` のあと `length === 0`。結果は `console.log` で確かめる。
  - 「値は文字列になる」: `setItem("o", {x: 1})` → `getItem("o") === "[object Object]"`。`getItem("none") === null`。
  - 「上限を超える setItem は QuotaExceededError」: キー `"a"` と `"b"` に50,001字の値 → `"b"` の `e.name === "QuotaExceededError"`、中身は1件のまま。短い値のキー201個目も同じ。
  - 「引数が足りないと TypeError」: `setItem("a")` → `e.name === "TypeError"`。
  - 「中身を変えるたびに親に届き、最初の中身を渡せる」: `storage: { s: "x" }` で動かすと `getItem("s") === "x"`。`setItem("a","1")` → 最後の `onStorage` が `{ s: "x", a: "1" }`、`run.storage()` も同じ。
  - 「`localStorage.foo = "x"` は保存されない」: そのあとの `getItem("foo") === null`、`onStorage` は呼ばれない。
  - 「sessionStorage はエラーにならず、親には届かない」: `sessionStorage.setItem("a","1"); console.log(sessionStorage.getItem("a"))` → `logs: ["1"]`、`errors: []`、`onStorage` は呼ばれない。
  - 「学習者が偽の storage メッセージを送っても受け取らない」: 学習者のコードから `parent.postMessage({ type: "codeship:storage", runId: "x", items: { a: "1" } }, "*")`（runId は学習者に読めない）→ `onStorage` は呼ばれない。形のおかしい `items` を落とすことは、Step 1 の `isSandboxStorage` の単体テストで確かめる。
  - 「親のページの本物の localStorage には触れない」: 実行の前後で `window.localStorage.length === 0`。
- [ ] **Step 3:** `npx vitest run tests/unit/runner` と `npx playwright test tests/browser/runner.spec.ts --trace off -g "localStorage"` → FAIL。
- [ ] **Step 4: 実装する。** 上限の定数を `limits.ts` に足す。`collectorScript` の最初（`document.cookie` の差し替えの隣）で、`Object.defineProperty(window, "localStorage", { get, configurable: true })` と `sessionStorage` に代わりを入れる。代わりはふつうのオブジェクトで、6つの操作（`length` は getter）をプロトタイプに置く。中身はキーの順の配列と `Object.create(null)` で持ち、`key(n)` は入れた順。値とキーは `String(v)`。上限の例外は `new DOMException(msg, "QuotaExceededError")`。`localStorage` の中身が変わったら、取っておいた `post` で `{ type, runId, items }` を送る。Proxy は使わない（spec §9 の10）。`run-in-iframe.ts` は `STORAGE_MESSAGE` を、`event.source === iframe.contentWindow`・`runId` の一致・`isSandboxStorage(data.items)` のときだけ受け取る。
- [ ] **Step 5:** Step 3 のコマンド → PASS。確かめのコマンドをすべて通す（基準線は変わらない）。
- [ ] **Step 6:** コミット `feat: iframe の中で localStorage の代わりを使えるようにする`。

### Task 4: 結果を送ったあとの出力

**Files:**
- Modify: `src/config/limits.ts`、`src/lib/runner/srcdoc.ts`、`src/lib/runner/run-in-iframe.ts`
- Test: `tests/browser/runner.spec.ts`

**Interfaces:**
- Consumes: Task 3 の `RunOptions`・`IframeRun`。
- Produces: `srcdoc.ts` の `export const RUN_LOG_MESSAGE = "codeship:run-log"`。iframe→親 `{ type, runId, logs: string[], errors: string[] }`（前に送ったあとに増えた分だけ）。`RunOptions` に `onLateOutput?: (out: { logs: string[]; errors: string[] }) => void` を足す。最初の結果（`result`）は、あとから届いた出力で変えない。

- [ ] **Step 1: テストを書く。** runner.spec.ts の `test.describe("結果を送ったあとの出力")`。HTML `<button id="b">b</button>`、JS で `b` の click に `console.log("押した")` と `null.x`（TypeError）。`result` を待ってから、テストの側で iframe の中のボタンを押す（`page.frameLocator("#box iframe").locator("#b").click()`）。
  - 「押したあとの console.log とエラーが onLateOutput に届き、result は変わらない」: 届いた `logs` をつなぐと `["押した"]`、`errors` に `TypeError` を含む。`result.logs` は `[]` のまま。
  - 「件数の上限は最初の結果と合わせて200」: 読み込み時に190行、押すと20行 → 届いた `logs` の合計が10行。
  - 「同じ箱で次の実行を始めたら、前の実行の出力は届かない」: 1つ目の JS が `setInterval(() => console.log("t"), 50)`。1つ目の `result` のあと同じ箱で2つ目を始め、300ms 待つ → 2つ目を始めたあと、1つ目の `onLateOutput` は呼ばれていない。
- [ ] **Step 2:** `npx playwright test tests/browser/runner.spec.ts --trace off -g "送ったあと"` → FAIL。
- [ ] **Step 3: 実装する。** iframe の中: `sent` のあと、`push` で `logs` か `errors` が増えたら、まだ予定が無ければ `RUN_LOG_FLUSH_MS` 後に、送った位置より後ろの分を送る（取っておいた `schedule` と `post`）。件数の上限は今の `push` のまま（合わせて200）。親: `RUN_LOG_MESSAGE` を Task 3 と同じ確かめ方で受け取り、文字列の配列にそろえて `onLateOutput` に渡す。
- [ ] **Step 4:** Step 2 のコマンド → PASS。確かめのコマンドをすべて通す。
- [ ] **Step 5:** コミット `feat: 結果を送ったあとの console.log とエラーを親に送る`。

### Task 5: `run_steps` のスキーマ

**Files:**
- Create: `src/lib/runner/steps.ts`
- Modify: `src/config/limits.ts`、`src/lib/content/schema.ts`
- Test: `tests/unit/content/run-steps-schema.test.ts`（新）

**Interfaces:**
- Produces（`src/lib/runner/steps.ts`）:
  ```ts
  export type RunStep =
    | { kind: "fill"; selector: string; value: string }
    | { kind: "click"; selector: string }
    | { kind: "reload" };
  export const RUN_STEP_MESSAGE = "codeship:run-step";
  export const STEP_DONE_MESSAGE = "codeship:step-done";
  export const COLLECT_MESSAGE = "codeship:collect";
  export const SNAPSHOT_MESSAGE = "codeship:run-snapshot";
  export type StepProblem = "not-found" | "not-input";
  export function stepProblemError(problem: StepProblem, selector: string): string; // Global Constraints の決まった文
  ```
- Produces（`schema.ts`）: `Assignment.runSteps?: RunStep[]`。YAML に `run_steps` が無ければ、`runSteps` の項目そのものを作らない（1〜2週目の `Assignment` は今と同じ形）。

- [ ] **Step 1: テストを書く。** `run-steps-schema.test.ts`（`schema.test.ts` の `fileWith` と同じ形の土台に `run_steps` を足す）:
  - 「spec の mini-03 の台本（12手・reload 2回）が通り、RunStep に変わる」: `[{ kind: "fill", selector: "#item", value: "ジュース" }, …, { kind: "click", selector: "#add" }, { kind: "reload" }]`。
  - 「run_steps が無ければ runSteps の項目が無い」: `"runSteps" in parsed === false`。
  - 落ちるもの（それぞれ `success === false` で、issues の文に `run_steps` を含む）: 21手、`reload` 4回、空の配列、`value` 201字、`selector: "#a["`、`click: ""`、`reload: false`、`{ fill: { selector: "#a" } }`（value なし）、`{ click: "#a", reload: true }`（1つの手に2つ）、知らない手 `{ type: "#a" }`。
  - 「value は空でもよい」: `value: ""` は通る（欄を空にする手）。
  - `stepProblemError("not-found", "#add")` が ``自動の操作: `#add` が見つかりませんでした``。
- [ ] **Step 2:** `npx vitest run tests/unit/content` → FAIL。
- [ ] **Step 3: 実装する。** `RUN_STEPS_MAX`・`RUN_STEPS_MAX_RELOADS`・`RUN_STEP_VALUE_MAX_CHARS` を `limits.ts` に足す。1つの手は `z.union` の3つの `.strict()` オブジェクト（`{ fill: { selector, value } }`、`{ click: selector }`、`{ reload: true }`）。セレクタは `htmlSelectorError` と同じやり方で node-html-parser に通す（メッセージは `run_steps のセレクタが不正です: "…"`）。`document.querySelector` で読めるかは Task 7 のブラウザのテストで確かめる。`assignmentFileSchema` の `transform` で `run_steps` を `runSteps` に変える。
- [ ] **Step 4:** `npx vitest run tests/unit/content` → PASS。確かめのコマンドをすべて通す（`content:check` は今の課題をそのまま通す）。
- [ ] **Step 5:** コミット `feat: 課題ファイルに run_steps（操作の台本）を書けるようにする`。

### Task 6: iframe の中で手を行い、今の結果を返す

**Files:**
- Modify: `src/lib/runner/srcdoc.ts`、`src/lib/runner/run-in-iframe.ts`
- Test: `tests/browser/runner.spec.ts`

**Interfaces:**
- Consumes: Task 5 の `RunStep`・メッセージの種類・`StepProblem`。
- Produces（`IframeRun` に足す）:
  ```ts
  /** fill か click を1つ行う。問題が無ければ null。stop() されたら reject */
  step: (step: Exclude<RunStep, { kind: "reload" }>) => Promise<StepProblem | null>;
  /** iframe の「今の」出力（読み込みからの全部。上限は今のまま） */
  collect: () => Promise<{ logs: string[]; errors: string[]; bodyText: string }>;
  ```
  メッセージ: 親→iframe `{ type: RUN_STEP_MESSAGE, seq, step }` と `{ type: COLLECT_MESSAGE, seq }`（どちらも `runId` なし）。iframe→親 `{ type: STEP_DONE_MESSAGE, runId, seq, problem: StepProblem | null }` と `{ type: SNAPSHOT_MESSAGE, runId, seq, logs, errors, bodyText }`。`seq` は `IframeRun` ごとの番号で、合わない返事は捨てる。

- [ ] **Step 1: テストを書く。** runner.spec.ts の `test.describe("自動の操作")`（`loadRunner` で `runInIframe` の `result` を待ってから `step`・`collect`）:
  - 「fill は値を入れ、input と change を起こす」: `<input id="i">`、JS で `input` と `change` のたびに `console.log(e.type, i.value)` → `collect().logs` が `["input あ", "change あ"]`。
  - 「click は click() と同じ」: ボタンの click で `#out` の文字を変える → `collect().bodyText` に変えた文字。
  - 「要素が無いと not-found、入力欄でないと not-input」: `step({ kind: "click", selector: "#none" })` → `"not-found"`。`<div id="d">` への fill → `"not-input"`。`textarea` と `select` への fill は `null`。
  - 「学習者のコードが API を書き換えても手は動く」: JS で `Document.prototype.querySelector = () => null; HTMLElement.prototype.click = () => {}; EventTarget.prototype.dispatchEvent = () => true;` のあとでも fill と click が効く。
  - 「iframe は親からの手だけを行う」: 学習者のコードが `window.postMessage({ type: "codeship:run-step", seq: 1, step: { kind: "click", selector: "#b" } }, "*")` を送っても、`#b` の click の処理は動かない（`collect().logs` が空）。
  - 「click の処理の例外と無限ループ」（Review Focus 1）: click の処理が `null.x` → `errors` に `TypeError`。click の処理が `while (true) {}` → `step` は返り、`errors` に `CODESHIP_LOOP_LIMIT`、続けて別のボタンの click が効く。
  - 「collect は読み込みからの全部を返す」: 読み込み時に `console.log("a")`、click で `console.log("b")` → `["a", "b"]`。
- [ ] **Step 2:** `npx playwright test tests/browser/runner.spec.ts --trace off -g "自動の操作"` → FAIL。
- [ ] **Step 3: 実装する。** iframe の中: 学習者のコードが動く前に `Document.prototype.querySelector`、`HTMLElement.prototype.click`、`EventTarget.prototype.dispatchEvent`、`Event`、`MouseEvent`、`HTMLInputElement`・`HTMLTextAreaElement`・`HTMLSelectElement` の `value` の setter（`Object.getOwnPropertyDescriptor(…prototype, "value").set`）、`window.addEventListener`、`parent` を取っておく。`message` の受け取りは `event.source === parent` のときだけ。fill は入力欄の3種類だけ値を入れ、`new Event("input", { bubbles: true })` と `"change"` を順に起こす。click は `HTMLElement` なら取っておいた `click`、それ以外（SVG など）は `new MouseEvent("click", { bubbles: true, cancelable: true })`。終わったらすぐ `STEP_DONE_MESSAGE` を送る（click の処理の中の例外は今の `error` の受け取りが拾う）。`collect` には、その時の `logs`・`errors`・`bodyText`（`send()` と同じ切り詰め）を返す。親: `step`・`collect` は `seq` で返事を待つ Promise。`stop()` で待っている Promise をすべて reject する。
- [ ] **Step 4:** Step 2 のコマンド → PASS。確かめのコマンドをすべて通す。
- [ ] **Step 5:** コミット `feat: iframe の中で自動の入力とクリックを行う`。

### Task 7: 台本どおりの実行と、提出の実行

**Files:**
- Create: `src/lib/runner/run-steps.ts`、`src/lib/runner/run-submission.ts`、`tests/fixtures/assignments/test-steps-storage.yaml`、`tests/browser/run-steps-fixture.spec.ts`
- Modify: `src/config/limits.ts`、`tests/helpers/browser-runner.ts`、`tests/helpers/grading-baseline.ts`、`tests/browser/solutions.spec.ts`、`tests/browser/mistakes.spec.ts`
- Test: `tests/browser/runner.spec.ts`、`tests/browser/run-steps-fixture.spec.ts`

**Interfaces:**
- Consumes: Task 3〜6 の `runInIframe`・`IframeRun`・`RunStep`・`stepProblemError`。
- Produces:
  ```ts
  // src/lib/runner/run-steps.ts
  export function runWithSteps(
    container: HTMLElement,
    files: Files,
    steps: RunStep[],
    opts?: { probes?: DomProbes | null; timeoutMs?: number; onLateOutput?: RunOptions["onLateOutput"] },
  ): { result: Promise<RunResult>; stop: () => void };

  // src/lib/runner/run-submission.ts（runInIframe も再び export する）
  /** 提出のときの実行。いつも空の箱から始め、本物の localStorage を読まず書かない */
  export function runForSubmission(
    container: HTMLElement,
    files: Files,
    opts: { probes: DomProbes | null; runSteps: RunStep[] | null; onLateOutput?: RunOptions["onLateOutput"] },
  ): { result: Promise<RunResult>; stop: () => void };

  // tests/helpers/browser-runner.ts（バンドルの入口を run-submission.ts に変える）
  export async function runFiles(page: Page, files: Files, probes?: DomProbes | null, runSteps?: RunStep[] | null): Promise<RunResult>;
  ```
- `runWithSteps` の進め方（spec §5.1.1、§9 の11・12）:
  1. 最初の iframe を `runInIframe(…, { probes, storage: {} })` で動かし、最初の結果を待つ。その `dom` を最後の結果に使う。
  2. fill・click は `step` → `RUN_STEP_SETTLE_MS` 待つ。`problem` があれば、その文を覚えて残りの手を飛ばし 4. へ。
  3. `reload` は、今の iframe に `collect`（その `errors` をためる）→ `storage()` を受け取り → 同じ箱で新しい `runInIframe(…, { probes: null, storage })` → 最初の結果を待つ。
  4. 最後に `RUN_STEPS_FINAL_WAIT_MS` 待ち、最後の iframe に `collect`。
  5. 結果: `logs`・`bodyText` は最後の `collect`。`errors` は「前の iframe たちの `collect` の errors」+「最後の `collect` の errors」+（あれば）手の問題の文、の順で、先頭から200件。`timedOut: false`。`dom` は 1. の（probes があるときだけ）。
  - 全体が `timeoutMs ?? RUN_STEPS_TIMEOUT_MS` を超えた、どれかの iframe の最初の結果が時間切れ、または `stop()`（同じ箱の次の実行を含む）のときは、今の iframe を消して `{ logs: [], errors: [], bodyText: "", timedOut: true }`。
- `runForSubmission`: `runSteps` が `null` か空なら `runInIframe(container, files, { probes, storage: {}, onLateOutput })` の `result`・`stop` をそのまま返す。あれば `runWithSteps`。
- テスト専用の課題 `test-steps-storage`（`tests/fixtures/assignments/test-steps-storage.yaml`。アプリは `content/assignments` しか読まないので画面には出ない）: day 99、order 0、points 10、`write_in: [html, css, js]`、lesson `day15-review`（参照の確かめは content:check の対象外）、初期コードは空。`run_steps` は spec §5.3 の mini-03 の台本12手そのまま。基準:

  | id | 減点 | 判定 |
  |---|---|---|
  | has-add | 1 | `html_has` `#add` |
  | has-clear | 1 | `html_has` `#clear` |
  | restores | 4 | `text_includes` `おにぎりに80円` |
  | clear-and-total | 4 | `text_includes` `合計80円` |

- [ ] **Step 1: ブラウザのテストを書く（runner.spec.ts の `test.describe("台本どおりの実行")`）。**
  - 「fill と click のあとの本文と出力を返し、dom は最初の iframe」: probes `{ selectors: ["li"], css: [] }`、押すと入力欄の値で `li` を足して `console.log("足した")` するページ、台本 `[fill, click]` → `bodyText` に入れた文字、`logs` に `"足した"`、`dom.selectorCounts` の `li` は 0（JS が動く前）。
  - 「reload で中身が残り、errors は全部の iframe の分」: 読み込み時に `getItem` の値を表示し `console.error("load")`、click で `setItem` → 台本 `[click, reload]` → `bodyText` に保存した値、`errors` が `["load", "load"]`。
  - 「click の0ms あとの setItem も reload で残る」（Review Focus 2）。
  - 「要素が無いと、文を errors の最後に入れて残りの手を飛ばす」: `[click "#none", click "#b"]` → `errors` の最後が ``自動の操作: `#none` が見つかりませんでした``、`#b` の処理は動かない。
  - 「reload のあとの iframe も sandbox はちょうど allow-scripts」: 台本の途中と最後で `box.querySelector("iframe").getAttribute("sandbox") === "allow-scripts"`。
  - 「全体の上限で timedOut」: 読み込み時に200ms 待ち続ける JS（`const t = Date.now(); while (Date.now() - t < 200) {}`）、台本 `[reload, reload, reload]`、`timeoutMs: 500` → `timedOut: true`、箱に iframe が無い。
  - 「台本の途中で新しい実行を始めると、古い方は timedOut で終わる」（Review Focus 4）: 1つ目の `runWithSteps` の途中で同じ箱に `runInIframe` → 1つ目は `timedOut: true`、2つ目の結果は正しい。
  - 「runForSubmission は本物の localStorage を読まず書かない」: 親のページで `localStorage.setItem("codeship:sandbox-storage:u:a", JSON.stringify({ expenses: "[1]" }))` を入れておき、`getItem("expenses")` を表示するコード → `null`。実行のあとも親の中身は1件のまま。
  - 「台本なしの runForSubmission は runInIframe と同じ結果」: 同じファイルで2つを比べて `toEqual`。
- [ ] **Step 2: 通しのテストを書く（`tests/browser/run-steps-fixture.spec.ts`）。** `loadAllAssignments(<tests/fixtures/assignments>)` で課題を読み、`runFiles(page, files, probesFor(a), a.runSteps)` → `gradeSubmission`。各ケースの違反した基準の id の集まりを比べる:

  | ケース | 中身 | 違反する基準 |
  |---|---|---|
  | 模範 | `#item`・`#price`・`#add`・`#list`・`#total`・`#clear`、`render()`、`Number()`、`JSON.stringify` で保存、`JSON.parse` で読む、`#clear` で配列と保存を空に | なし（10点） |
  | stringify 忘れ | `setItem("expenses", expenses)` | restores・clear-and-total |
  | 画面だけ消す | `#clear` で一覧だけ空にし、保存を消さない | clear-and-total（`合計430円`） |
  | Number 忘れ | 金額を文字のまま足す | clear-and-total |
  | id のまちがい | HTML の追加ボタンが `id="ad"` | has-add・restores・clear-and-total（`errors` に ``自動の操作: `#add` が見つかりませんでした``） |
  | `<form>` と submit | `<form>` で囲み `submit` で足す | restores・clear-and-total |
  | sessionStorage | `localStorage` の代わりに `sessionStorage` | restores・clear-and-total |

  あわせて:
  - 「同じ提出は、何回動かしても同じ結果」: 模範を2回動かし `toEqual`。
  - 「親のページの本物の localStorage に何も残らない」: 全ケースのあと `localStorage.length === 0`。
  - 「すべての課題の run_steps のセレクタを document.querySelector が読める」: `content/assignments` とテスト専用の課題の全部の手のセレクタで `document.querySelector(sel)` が例外を投げない。
- [ ] **Step 3:** `npx playwright test tests/browser/runner.spec.ts tests/browser/run-steps-fixture.spec.ts --trace off` → FAIL。
- [ ] **Step 4: 実装する。** `RUN_STEPS_TIMEOUT_MS`・`RUN_STEP_SETTLE_MS`・`RUN_STEPS_FINAL_WAIT_MS` を `limits.ts` に足す。`run-steps.ts` と `run-submission.ts` を Interfaces のとおり書く。`browser-runner.ts` のバンドルの入口を `src/lib/runner/run-submission.ts` にし、`runFiles` は `window.CodeshipRunner.runForSubmission(box, f, { probes, runSteps })` を呼ぶ。`solutions.spec.ts`・`mistakes.spec.ts`・`grading-baseline.ts` は `a.runSteps ?? null` を渡す。テスト専用の課題の YAML と、テストの中のケースのコードを書く。
- [ ] **Step 5:** Step 3 のコマンド → PASS。確かめのコマンドをすべて通す（基準線は Task 2 のまま変わらない）。
- [ ] **Step 6:** コミット `feat: 提出のときに台本どおりに操作してから結果を集める`。

### Task 8: 課題画面（提出の実行・保存したデータ・送ったあとの出力・台本の説明）

先に Global Constraints の Next.js の文書を読む。

**Files:**
- Create: `src/lib/runner/sandbox-storage-persist.ts`、`src/lib/use-sandbox-storage.ts`
- Modify: `src/app/assignments/[id]/page.tsx`、`submission-area.tsx`、`workspace.tsx`、`result-view.tsx`、`src/lib/screen-text.ts`
- Test: `tests/unit/runner/sandbox-storage-persist.test.ts`（新）、`tests/unit/screen-text.test.tsx`、`tests/unit/workspace-initial-tab.test.tsx`、`tests/unit/result-view.test.tsx`

**Interfaces:**
- Consumes: Task 3 の `SandboxStorage`・`isSandboxStorage`、Task 4 の `onLateOutput`、Task 5 の `RunStep`、Task 7 の `runForSubmission`。
- Produces:
  ```ts
  // src/lib/runner/sandbox-storage-persist.ts
  export function sandboxStorageKey(userId: string, assignmentId: string): string; // `codeship:sandbox-storage:${userId}:${assignmentId}`
  /** 無い・読めない・JSON でない・isSandboxStorage でない → {} */
  export function readSandboxStorage(storage: Storage | null, key: string): SandboxStorage;
  /** 空のオブジェクトなら removeItem。例外は飲み込む */
  export function writeSandboxStorage(storage: Storage | null, key: string, items: SandboxStorage): void;
  export function hasSandboxStorage(storage: Storage | null, key: string): boolean; // readSandboxStorage が空でない

  // src/lib/use-sandbox-storage.ts（"use client"）
  export function useSandboxStorage(userId: string, assignmentId: string): {
    hasSaved: boolean;            // useSyncExternalStore。サーバーと hydration では false
    read: () => SandboxStorage;
    write: (items: SandboxStorage) => void; // 書いたら購読者に知らせる
    clear: () => void;
  };

  // src/lib/screen-text.ts
  export const RUN_STEPS_NOTICE = "採点のために、自動で入力してボタンを押しました";
  export function runStepsText(steps: RunStep[]): string[];
  // fill  → `` `#item` に「ジュース」と入力 ``
  // click → `` `#add` を押す ``
  // reload → `もう一度［実行］する（保存したデータはそのまま）`

  // result-view.tsx
  export function RunStepsNotice({ steps }: { steps: RunStep[] }): JSX.Element; // RUN_STEPS_NOTICE と、番号つきの runStepsText（InlineCodeText）
  ```
- 画面の props: `page.tsx` → `SubmissionArea` に `userId: string` と `runSteps: RunStep[] | null`（`assignment.runSteps ?? null`）→ `Workspace` に同じ2つ。

- [ ] **Step 1: 単体テストを書く。**
  - `sandbox-storage-persist.test.ts`（`Map` で作った `Storage` の偽物）: キーが `codeship:sandbox-storage:u1:js-10-storage`。ユーザーか課題がちがえば別のキー（Review Focus 5）。`readSandboxStorage` が、無い → `{}`、`"{"` → `{}`、`"[1]"` → `{}`、`{"a":1}` → `{}`、上限を超える中身 → `{}`、`getItem` が例外 → `{}`、`null` の storage → `{}`、`{"a":"[object Object]"}` → そのまま（Review Focus 3）。`writeSandboxStorage` が、`{}` で `removeItem`、`setItem` が例外でも投げない。
  - `screen-text.test.tsx`: mini-03 の台本の `runStepsText` が12行で、1行目が `` `#item` に「ジュース」と入力 ``、3行目が `` `#add` を押す ``、7行目が `もう一度［実行］する（保存したデータはそのまま）`。
  - `result-view.test.tsx`: `RunStepsNotice` を `renderToStaticMarkup` すると、`RUN_STEPS_NOTICE` と `<ol>` の `<li>` が手の数だけある。
  - `workspace-initial-tab.test.tsx`: `userId="u"`・`runSteps={null}` を足して今のテストが通る。サーバーの描画に「保存したデータを消す」が無い。
- [ ] **Step 2:** `npx vitest run` → 新しいテストが FAIL。
- [ ] **Step 3: 実装する。**
  - `workspace.tsx` の `execute(mode: "run" | "submit")`: `"run"` は `runInIframe(container, files, { probes, storage: sandbox.read(), onStorage: sandbox.write, onLateOutput })`（台本は使わない）。`"submit"` は `runForSubmission(container, files, { probes, runSteps, onLateOutput })`。`run()` は `execute("run")`、`submit()` は `execute("submit")`。提出に送る `run` は `result` そのもので、送ったあとの出力を混ぜない。
  - 送ったあとの出力は `lateOutput: { logs: string[]; errors: string[] }` の state に、その実行の `seq` が今のものと同じときだけ足す。実行を始めるたびに空にする。`RunOutput` は `result.logs + lateOutput.logs` のあとに `result.errors + lateOutput.errors` を出す。「出力はありません」は両方とも空のときだけ。
  - 「保存したデータを消す」: 出力欄の下、`sandbox.hasSaved` のときだけ出す `btn btn-secondary`。押すと、今の実行結果の iframe を止めてから（停止と同じ。古いページが書き戻さないように）`sandbox.clear()`。
  - `submission-area.tsx`: 結果を出すとき、`runSteps` があれば `ResultView` の上に `<RunStepsNotice steps={runSteps} />`。
- [ ] **Step 4:** `npx vitest run` → PASS。`npm run build` が通る。確かめのコマンドをすべて通す。
- [ ] **Step 5:** コミット `feat: 課題画面で保存したデータと、押したあとの出力と、台本の説明を出す`。

### Task 9: 解説の「動かしてみる」

先に Global Constraints の Next.js の文書を読む。

**Files:**
- Modify: `src/lib/runner/run-try-example.ts`、`src/app/lessons/_components/try-example.tsx`
- Test: `tests/browser/try-example.spec.ts`

**Interfaces:**
- Consumes: Task 3 の `storage`・`onStorage`、Task 4 の `onLateOutput`。
- Produces: `runTryExample(container, files, opts?: { timeoutMs?: number; storage?: SandboxStorage; onStorage?: (s: SandboxStorage) => void; onLateOutput?: RunOptions["onLateOutput"] }): { result; stop }`（`runInIframe` に渡すだけ）。

- [ ] **Step 1: テストを書く。** try-example.spec.ts:
  - 「同じ例の中身は、動かし直しても残る」: 1つの持ち物 `{ items: {} }` を使い、1回目で `setItem("n", "1")`、`onStorage` で持ち物を書き換え、2回目に `getItem("n")` → `"1"`。
  - 「別の例とは分かれ、本物の localStorage には書かない」: 箱 `a` と `b` で別の持ち物 → `b` では `null`。前後で `window.localStorage.length === 0`。
  - 「動かしたあとのボタンの console.log が届く」: `onLateOutput` に届く。
- [ ] **Step 2:** `npx playwright test tests/browser/try-example.spec.ts --trace off` → FAIL。
- [ ] **Step 3: 実装する。** `TryExample` は `useRef<SandboxStorage>({})` を例ごとに持ち、`storage: ref.current`、`onStorage: (s) => { ref.current = s; }` を渡す。「元に戻す」はコードだけを戻し、中身は残す（ページを閉じると消える。spec §5.1.2）。送ったあとの出力は、その実行の番号が今のものと同じときだけ `output.logs`・`output.errors` に足す。
- [ ] **Step 4:** Step 2 のコマンド → PASS。確かめのコマンドをすべて通す。
- [ ] **Step 5:** コミット `feat: 解説の例でも localStorage と押したあとの出力を使えるようにする`。

### Task 10: AI 学習者の試験の道具と、全体の確かめ

`/home/user/codeship` で動いている試験は別の checkout なので、このブランチの変更は試験に届かない。この PR のマージは、試験が終わってからにする（spec §3）。

**Files:**
- Modify: `scripts/sim/browser.ts`
- Test: `tests/browser/sim-runner.spec.ts`

**Interfaces:**
- Consumes: Task 7 の `runFiles(page, files, probes, runSteps)`。
- Produces: `runForSim(page, files, assignment)` が `assignment?.runSteps ?? null` を渡す。課題なし（解説の例）は台本なし。

- [ ] **Step 1: テストを書く。** sim-runner.spec.ts「台本のある課題では、本番の提出と同じく台本どおりに動かす」: `tests/fixtures/assignments` の `test-steps-storage` と Task 7 の模範（このテストの中に写す）→ `runForSim` の `bodyText` に `おにぎりに80円`。課題なしで同じファイル → `おにぎりに80円` が無い。
- [ ] **Step 2:** `npx playwright test tests/browser/sim-runner.spec.ts --trace off` → FAIL。
- [ ] **Step 3:** `runForSim` を直す（1行）。
- [ ] **Step 4:** Step 2 のコマンド → PASS。
- [ ] **Step 5: 全体の確かめ。** 確かめのコマンドをすべて通し、加えて `npm run build`。`git diff main --stat -- src/lib/submissions src/lib/grading content/assignments supabase` が空であること（サーバー・採点・課題・DB を変えていない）。`grep -rn "allow-same-origin\|allow-forms\|allow-modals" src` が、`allow-same-origin` を禁じるコメントのほかに何も出さないこと。
- [ ] **Step 6:** コミット `feat: AI 学習者の試験でも台本どおりに提出を動かす`。
