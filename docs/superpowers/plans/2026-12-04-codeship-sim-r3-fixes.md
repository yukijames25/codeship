# AI 学習者 3周目の直し（計画8）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 3周目（r3）の監督の洗い出しで見つかった F1〜F9 と、保存庫の候補3件を入れて、4周目（r4）で基準1を判定できる状態にします（並列の Bash を sim が止め、通知で知った疑いなどを機械で数え、`sim run` で「押す・打つ」の結果を見せます）。

**Architecture:**
- 並列の Bash は、Claude Code が順に動かすので、ロックでは止まりません。wrapper が呼ばれた時刻（`SIM_CALLED_AT`）と、前の sim が終わった時刻（`state.json` の `lastEndedAt`）の間が短ければ、`same-turn` で断ります。まず記録だけを入れて、本物の学習者で 250ms のしきい値を確かめてから（Task 1）、断ります（Task 2）。`busy` のロックと組にします。
- sim が止めた試み（`;` でつないだ2つ目、同じ発言の2つ目）は、transcript の判定で `deniedAttempts` に入れ、`valid` に効かせません。
- 監督の前に機械で付ける印（通知で知った疑い・run の前の考察・notes の見出し）は、transcript を読む新しいファイル `scripts/sim/transcript-checks.ts` にまとめ、`sim:summary` の表に出します。
- 「■ 操作の結果」は `scripts/sim/operate.ts` に置き、採点・画像・中身のハッシュを取ったあとで、同じコードを使い捨ての iframe でもう一度動かして試します。`src/lib/runner` は変えません。
- 教材と保存庫の変更（mini-01・mini-02・html-04・js-03 と day5 の解説）は、最後の Task 6 の1つにまとめます。

**Tech Stack:** TypeScript、tsx、Vitest、Playwright（Chromium）、zod、postcss、Claude Code `claude -p` 2.1.336。

**Spec:** `docs/superpowers/specs/2026-12-04-sim-r3-findings.md`（`sim-runs/r3/findings.md` の写し）。**別の設計書はありません。この findings が spec です。** 学習者の仕組みの元の設計は `docs/superpowers/specs/2026-12-04-learner-sim-design.md`、1つ前の計画は `docs/superpowers/plans/2026-12-04-codeship-sim-r2-fixes.md`。

## Global Constraints
- ¥0。Max プランの OAuth だけで動かします。API キーも `--bare` も使いません。DB・SQL の変更なし。新しい npm 依存なし。
- 学習者は、リポジトリを読みません。`buildClaudeArgs` の `--safe-mode`・`--restricted` と、許可・禁止の一覧は変えません（wrapper に環境変数の行を1つ足すだけ）。
- iframe の sandbox は `allow-scripts` だけ。`src/lib/runner/**` は変えません（計画6b が同時に書きかえています）。F5 は `scripts/sim/` の中だけで行います。
- Playwright は必ず `--trace off`。`playwright install` はしません。
- `scripts/sim/` に、内容に固有のコード（課題 id、日の番号、課題の数）を書きません。
- 保存庫の `type` と `hits` は、Chromium での見え方（`npm run sim:render`）で決め、採点の結果を写しません。label は Chromium で起きることだけを言います。
- 解説には、その日までに教えた言葉だけを使います。学習者向けの文はやさしい日本語の です・ます体。用語は解説と同じ（実行結果、出力、名札、入力欄、ボタン）。
- 模範解答（`tests/fixtures/solutions`）は満点のまま。`mistakes:verify`、`mistakes:stats -- --strict`、`content:check` を通します。中身を変えた課題（mini-02・js-03）には、検証済みの新しい間違いを1件以上足します。
- 監督とメンター（`SIM_PERSONA` なし）は、`same-turn`・ロック・まちがいの注入を受けません。
- **計画6b と同時に進みます。** 6b の Task 1 は、1〜2週目の全課題の保存庫で採点の基準線を記録します。この計画の mini-01・mini-02・html-04・js-03 の YAML と保存庫の変更は、**Task 6 の1つのコミットだけ**に入れます（6b はマージのときに、基準線を1回だけ作り直せばすみます）。ほかの Task は `content/` に触れません。`scripts/sim/browser.ts` も 6b が最後の Task で変えるので、Task 4 の `browser.ts` の変更は `withSimBrowser` の数行だけにし、中身は `operate.ts` に置きます。
- ドキュメントに本物のメールアドレスを書きません。計画と報告は日本語で書きます。push しません。

## Review Focus
1. **別の発言の命令を、`same-turn` で誤って断ること。** `SIM_CALLED_AT` が無い・数でない、`lastEndedAt` の無い古い state.json、監督（persona なし）では、どれも断らない。→ Task 2 の「時刻が読めないときと監督は断らない」。
2. **残ったロックで、学習者がずっと進めなくなること。** sim が途中で殺されて `sim.lock` が残っても、`BUSY_STALE_MS` を過ぎたら取り直して動く。→ Task 2 の「古いロックは取り直す」。
3. **操作の試しが、学習者のコードで止まること。** 押すと止まらないループになるボタン、押すと自分を消すボタン、隠れたボタンでも、`sim run` が終わり、その行が「押せませんでした」か結果になる。→ Task 4 の browser テスト。
4. **古い記録を読むこと。** `gapMs` の無い commands.jsonl、`unparsedInjected` の無い submissions.jsonl、transcript.jsonl・notes.md・session.json の無いペルソナでも、`sim:summary` が書け、印は 0 になる。→ Task 1・Task 3・Task 5 の summary のテスト。
5. **道具が入れたまちがいを、学習者のものとして数えること。** うっかりで CSS が読めなくなった提出は `unparsed` に入らず、学習者が自分で壊した CSS は今までどおり `unparsed` に入る。→ Task 5 の「学習者が自分で壊したものは unparsed のまま」。

---

## File Structure

| ファイル | 受け持ち |
|---|---|
| `scripts/sim/same-turn.ts`（新） | `SAME_TURN_MS`、時刻の読み取り、間の集計、断りの文（Task 2 で `SAME_SHELL_MESSAGE` もここへ移す）。app.ts と transcript.ts と summary.ts が使う（playwright を読みこまない）。 |
| `scripts/sim/app.ts`、`scripts/sim/state.ts` | 時刻の記録、`same-turn` とロック、操作の結果の行、提出のときの `unparsedInjected`、ime の CSS。 |
| `scripts/sim/learner/claude-args.ts` | wrapper の `SIM_CALLED_AT` の行。 |
| `scripts/sim/learner/transcript.ts` | transcript を順に読む `transcriptItems`、sim が止めた試みを `deniedAttempts` に入れる。 |
| `scripts/sim/transcript-checks.ts`（新） | 通知で知った疑い、run の前の考察。 |
| `scripts/sim/summary.ts` | 表の行（間・印・notes の見出し）。 |
| `scripts/sim/operate.ts`（新） | 使い捨ての iframe で、名札・数の入力欄・ボタンを試し、文にする。 |
| `scripts/sim/browser.ts` | `withSimBrowser` から `operate.ts` を呼ぶ数行だけ。 |
| `scripts/sim/inject.ts`、`scripts/sim/syllabus.ts` | ime の CSS の全角（F9）、入れたまちがいを戻す関数と `unparsedInjected`（F8）。 |
| `scripts/sim/prompts/{learner-base,persona-literal,supervisor}.md` | F5・F7 の行、監督の読み方。 |
| `content/**`、`docs/superpowers/notes/2026-12-04-grader-blind-spots.md` | Task 6 だけ。 |

---

### Task 1: 前の sim との間を記録し、しきい値を確かめる（F1 の記録だけ）
**Files:**
- Create: `scripts/sim/same-turn.ts`
- Modify: `scripts/sim/learner/claude-args.ts`（`wrapperScript`）、`scripts/sim/app.ts`（`SimDeps`、`runCommand`、`depsFromEnv`）、`scripts/sim/state.ts`（`SimState`、`CommandRecord`、`readState`）、`scripts/sim/summary.ts`
- Test: `tests/unit/sim/same-turn.test.ts`（新）、`tests/unit/sim/learner.test.ts`、`tests/unit/sim/gates.test.ts`、`tests/unit/sim/summary.test.ts`

r3 の要点: Claude Code は並列の Bash を順に動かすので、ロックでは止まらない。並列の2つ目以降は、前が終わってから 1.21 秒以内（transcript の時刻）に始まり、別の発言どうしは最小 1.31 秒だった。transcript の時刻では近すぎて分けられないので、wrapper の時刻で測る。この Task では断らず、記録だけをする。

**Interfaces:**
- Produces:
  - `same-turn.ts`: `export const SAME_TURN_MS = 250`、`export function parseCalledAt(raw: string | undefined): number | null`（13桁の数字だけを ms として読む。ほかは null）、`export function gapStats(commands: { gapMs?: number }[], thresholdMs: number = SAME_TURN_MS): { below: number; minAbove: number | null }`。
  - `SimState.lastEndedAt: number | null`（前の sim が終わった時刻、ms。学習者のときだけ書く）。`CommandRecord.gapMs?: number`（`calledAt - lastEndedAt`。どちらかが無ければ書かない）。`SimDeps.calledAt?: number | null`。
  - wrapper の行: `export SIM_CALLED_AT="$(date +%s%3N)"`（`export PATH=…` のあと、`exec` の前）。`depsFromEnv` は `calledAt: parseCalledAt(env.SIM_CALLED_AT)`。

- [ ] **Step 1: 失敗するテストを書く**
```ts
// same-turn.test.ts
expect(parseCalledAt("1764817200040")).toBe(1764817200040);
expect(parseCalledAt(undefined)).toBeNull();
expect(parseCalledAt("")).toBeNull();
expect(parseCalledAt("abc")).toBeNull();
expect(parseCalledAt("%3N")).toBeNull(); // date が %3N を知らないとき
expect(gapStats([{ gapMs: 40 }, {}, { gapMs: 1300 }, { gapMs: 2000 }])).toEqual({ below: 1, minAbove: 1300 });
expect(gapStats([])).toEqual({ below: 0, minAbove: null });
```
  - `learner.test.ts`（`describe("wrapperScript")`）: 出力に `export SIM_CALLED_AT="$(date +%s%3N)"` の行があり、`export PATH=` の行よりあと、`exec ` の行より前。
  - `gates.test.ts`（`makeDeps` の opts に `calledAt?: number | null` を足す。`const NOW = Date.parse("2026-12-04T03:00:00Z")`）:
```ts
it("学習者の sim は、終わった時刻を lastEndedAt に残し、次の命令に gapMs を残す（断らない）", async () => {
  const { deps } = makeDeps("literal", { calledAt: NOW - 5000 });
  await runCommand(["course"], deps);
  expect(readState(deps.stateDir).lastEndedAt).toBe(NOW);
  deps.calledAt = NOW + 40;
  const r = await runCommand(["course"], deps);
  expect(r.exitCode).toBe(0);
  expect(commands(deps).map((c) => c.gapMs)).toEqual([undefined, 40]);
});
it("監督（persona なし）と、calledAt の無い命令は gapMs を残さず、監督は lastEndedAt も書かない", async () => {});
```
  - `summary.test.ts`: commands.jsonl の `gapMs` が `[40, 1300]` のペルソナで、表に `- 前の sim との間: 250ms 未満 1 回、250ms 以上の最小 1300 ms（250ms 未満は、同じ発言の2つ目の疑い）`。`gapMs` が1つも無ければ `- 前の sim との間: 250ms 未満 0 回、250ms 以上の最小 -（250ms 未満は、同じ発言の2つ目の疑い）`。「250ms」の数は `SAME_TURN_MS` から作る。

- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim/same-turn.test.ts tests/unit/sim/learner.test.ts tests/unit/sim/gates.test.ts tests/unit/sim/summary.test.ts` / Expected: FAIL（`same-turn.ts` が無い、`lastEndedAt` が undefined）

- [ ] **Step 3: 実装する**
  - `runCommand`: dispatch の前に `readState(deps.stateDir).lastEndedAt` を読み、学習者で `calledAt` と `lastEndedAt` が両方あれば `gapMs` を commands.jsonl の行に入れる。行を書いたあと、学習者なら `lastEndedAt = deps.now().getTime()` を書く（断った命令でも書く）。
  - `readState`: `lastEndedAt` は数なら読み、ほかは null（古い state.json）。
  - `summary.ts`: `PersonaStats.gaps: { below: number; minAbove: number | null }` を足し、上の行を「sim に断られた命令」の行のあとに出す。
  - `supervisor.md` の `commands.jsonl` の説明に「`gapMs`: wrapper が呼ばれた時刻と、前の sim が終わった時刻の間（ms）」を足す。

- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/sim && npm run typecheck` / Expected: PASS

- [ ] **Step 5: コミット**
```bash
git add scripts/sim tests/unit/sim
git commit -m "feat(sim): wrapper の時刻で、前の sim との間を記録する（断らない）"
```

- [ ] **Step 6: 本物の学習者で、しきい値を確かめる**（Max プランの OAuth。API キーは使わない。`sim-runs/` は Git の対象外）
```bash
npm run sim:learner -- start --run r3-gap --persona literal --timeout-min 10
npm run sim:summary -- r3-gap
```
  見るもの:
  - `sim-runs/r3-gap/summary.md` の「前の sim との間」の行（250ms 未満の回数 N、250ms 以上の最小 M）。
  - 期待する N: `sim-runs/r3-gap/literal/status.json` の `violations` のうち、理由が「同じ発言で Bash を2つ以上出した」ものの、2つ目以降の sim の数と、理由が「命令をつないでいる」ものの、2つ目以降の sim の数の合計 E。

  決め方:
  - N = E かつ M ≥ 1000 なら、`SAME_TURN_MS = 250` のまま。
  - N = E で M が 250 以上 1000 未満、または E = 0（並列が起きなかった）で M ≥ 250 なら、250 のまま。ただし報告に M を書く。
  - N ≠ E か、M < 250 なら、断る段に進まない。N・E・M と、250ms 未満の gapMs の一覧を書いて BLOCKED で報告する。
  - 結果（N、E、M、決めた値）を、この Task の報告に書く。Task 2 はその値を使う。

### Task 2: 同じ発言の2つ目を断り、sim が止めた試みを deniedAttempts にする（F1）
**Files:**
- Modify: `scripts/sim/same-turn.ts`、`scripts/sim/app.ts`（`dispatch`、`runCommand`、`SAME_SHELL_MESSAGE` を移す）、`scripts/sim/state.ts`（`REFUSAL_KINDS`）、`scripts/sim/learner/transcript.ts`、`scripts/sim/summary.ts`（`REFUSAL_LABELS`）、`scripts/sim/prompts/supervisor.md`
- Test: `tests/unit/sim/gates.test.ts`、`tests/unit/sim/learner.test.ts`（`describe("scanTranscript")`）

**Interfaces:**
- Consumes: Task 1 の `SAME_TURN_MS`（Task 1 の報告の値）、`SimDeps.calledAt`、`SimState.lastEndedAt`、`gapMs`。
- Produces:
  - `same-turn.ts`: `export const SAME_SHELL_MESSAGE`（app.ts から移す。文は今のまま）、`export const SAME_TURN_MESSAGE = "sim の命令は、1回に1つだけ打ちます。前の命令の結果を読む前に、この命令が届きました。この命令は動かしませんでした。前の命令の結果を読んでから、この命令だけを、もう一度打ちます。"`、`export const BUSY_STALE_MS = 10 * 60_000`。
  - `REFUSAL_KINDS` に `"same-turn"`。`REFUSAL_LABELS["same-turn"] = "同じ発言の2つ目"`。
  - `transcript.ts`: `export interface ToolCall { id: string | null; messageId: string | null; name: string; input: Record<string, unknown>; result: string | null; isError: boolean; denied: boolean }`、`export type TranscriptItem = { kind: "tool"; call: ToolCall } | { kind: "text"; text: string }`、`export function transcriptItems(lines: string[]): TranscriptItem[]`（出た順。`text` は assistant の `text` ブロック。`result` は `tool_use_id` で対にした tool_result の文、無ければ null）。`scanTranscript` の形は今のまま。

断る順（学習者だけ）: ロック → `same-shell` → `same-turn`（`gapMs < SAME_TURN_MS`。負の値も含む）→ 今の dispatch。
- `same-turn` の文: `SAME_TURN_MESSAGE` の次の行に `次の命令を打ちます: sim <argv>`（`same-shell` と同じ形。外を指す引数があれば、`same-shell` と同じく `OUTSIDE_ARG_MESSAGE` にする）。断っても `lastEndedAt` は書く（3つ目の並列も断れるように）。
- ロック: `<stateDir>/sim.lock` を `fs.openSync(file, "wx")` で作り、dispatch と commands.jsonl の行を書き終えたら `finally` で消す。`EEXIST` で、ロックの更新時刻が `BUSY_STALE_MS` より新しければ、`same-turn` で断る（state.json は書かない。commands.jsonl の行は書く）。古ければ消して取り直す。

transcript の判定（sim が止めたものは、実行されていないので違反にしない）:
- 理由が「命令をつないでいる」の Bash で、`;`・`&&`・`||`・改行で分けた各部分が `checkBashCommand` で null（sim の命令1つ）で、`result` が `SAME_SHELL_MESSAGE` を含むもの → `deniedAttempts`（理由 `"つないだ2つ目からを、sim が止めた"`）。
- 同じ `messageId` に、断られていない Bash が2つ以上あり、最初の1つ以外のすべての `result` が `SAME_TURN_MESSAGE` を含むもの → その発言は `deniedAttempts` に1件（理由 `"同じ発言の2つ目からを、sim が止めた"`）。1つでも含まなければ、今のとおり違反1件。

- [ ] **Step 1: 失敗するテストを書く**
  - `gates.test.ts`:
```ts
it("学習者で gapMs が SAME_TURN_MS 未満なら same-turn で断り、動かさない。次の行は、そのまま打てる命令", async () => {
  const { deps } = makeDeps("literal", { calledAt: NOW - 5000 });
  await runCommand(["course"], deps);
  deps.calledAt = NOW + SAME_TURN_MS - 1;
  const r = await runCommand(["lesson", "day1-html"], deps);
  expect(r.exitCode).toBe(1);
  expect(r.output).toContain(SAME_TURN_MESSAGE);
  expect(lastLine(r.output)).toBe("次の命令を打ちます: sim lesson day1-html");
  expect(commands(deps).at(-1)?.refused).toBe("same-turn");
  expect(readState(deps.stateDir).readLessons).not.toContain("day1-html");
});
it("gapMs がちょうど SAME_TURN_MS なら通る", async () => {});
it("時刻が読めないとき（calledAt null、lastEndedAt の無い古い state.json）と監督は断らない", async () => {});
it("3つ目の並列も断る（断った命令も lastEndedAt を書く）", async () => {});
it("ロックが新しければ same-turn で断り、state.json を書かない。古いロック（BUSY_STALE_MS より前）は取り直す。終わったらロックは消える", async () => {
  // fs.utimesSync で sim.lock の時刻を変える
});
```
  - `learner.test.ts`（`result(id, text, isError)` の補助は前の計画のもの）:
```ts
it("sim; sim で、2つ目を sim が同じシェルで止めたら deniedAttempts（valid は true）", () => {
  const r = scan(use("Bash", { command: "sim course; sim lesson day1-html" }, "m1", "t1"), result("t1", `…\n${SAME_SHELL_MESSAGE}\n次の命令を打ちます: sim lesson day1-html`, true));
  expect(r.violations).toEqual([]);
  expect(r.deniedAttempts[0].reason).toBe("つないだ2つ目からを、sim が止めた");
  expect(r.valid).toBe(true);
});
it("つないだ中に sim 以外があるか、止めた文が無ければ、今のとおり違反", () => {});
it("同じ発言の2つ目からが、どれも SAME_TURN_MESSAGE で止まっていれば deniedAttempts に1件。1つでも動いていれば違反1件", () => {});
it("transcriptItems は、道具の呼び出しと assistant の文を出た順に返し、結果を対にする", () => {});
```

- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim/gates.test.ts tests/unit/sim/learner.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装する**（上の順・文・判定のとおり。`scanTranscript` は `transcriptItems` の上に書き直す）。あわせて:
  - `supervisor.md`: `refused` の説明に `same-turn`（同じ発言の2つ目、またはロック中の2つ目）を足し、`deniedAttempts` の説明に「sim が止めた、つないだ2つ目と同じ発言の2つ目も入る」を足す。
  - `learner-base.md` は変えない（「sim の命令は1回に1つだけ打ち、結果を読んでから次を打ちます」がもうある）。

- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/sim && npm run typecheck && npm run lint` / Expected: PASS

- [ ] **Step 5: コミット**
```bash
git add scripts/sim tests/unit/sim
git commit -m "feat(sim): 同じ発言の2つ目の sim を断り、sim が止めた試みを違反に数えない"
```

### Task 3: 監督の前の印（通知で知った疑い・run の前の考察・notes の見出し）と、literal の1行（F2・F5 の印・F7）
**Files:**
- Create: `scripts/sim/transcript-checks.ts`
- Modify: `scripts/sim/summary.ts`、`scripts/sim/prompts/persona-literal.md`、`scripts/sim/prompts/supervisor.md`
- Test: `tests/unit/sim/transcript-checks.test.ts`（新）、`tests/unit/sim/summary.test.ts`、`tests/unit/sim/prompts.test.ts`

r3 の要点: literal と ime も、入れたまちがいを「file modified」の通知で知っていた（literal は気づいたうえで残し、ime は Read の前に言い当てた）。mtime の直しは PR #11 で入った。ここでは、同じことが起きたかを機械で数える。ime は run の前に考察を書いた。notes の見出しが一覧の名前になっていない。literal は試験の作り方まで読んでいる。

**Interfaces:**
- Consumes: Task 2 の `transcriptItems`、`ToolCall`。`CommandRecord.injected`、`isSlipKey`、`resolveItemId`（`run-learner.ts`）。
- Produces（`transcript-checks.ts`）:
  - `export interface NoticeSuspicion { assignmentId: string; key: string; by: "edit" | "write" | "text" }`
  - `export function noticeSuspicions(lines: string[], commands: CommandRecord[], workDir: string): NoticeSuspicion[]`
  - `export function reflectionsBeforeRun(lines: string[], workDir: string): string[]`（課題 id。出た順、重ねない）
  - `summary.ts`: `export function notesHeadingMarks(notes: string, content: SimContent): string[]`（`## ` の見出しのうち、`resolveItemId` で id が引けないもの。出た順、重ねない）。`PersonaStats` に `noticeSuspicions: NoticeSuspicion[]`、`reflectionsBeforeRun: string[]`、`notesHeadingMarks: string[]`。

規則:
- **通知で知った疑い:** `injected` のある commands.jsonl の行ごとに、transcript の Bash の呼び出しのうち、`result` がその行の `output` の最後の空でない行を含む最初のものを「入れた run」とする（見つからなければ、その行は調べない）。入れたファイルは `path.resolve(workDir, argv[2], injected.file)`。入れた run のあと、次のどれかが先に来るまで見る: そのファイルの Read（ここで終わり、疑いなし）、同じ課題の次の `sim run`（終わり）。その間に次があれば、その `key` に疑い1件（最初の1つだけ）:
  - `edit`: そのファイルへの Edit（`denied` でないもの。結果がエラーでも数える）の `old_string` が `to.trim()` を含む。
  - `write`: そのファイルへの Write の `content` が `to.trim()` を含まない（読まずに直した）。
  - `text`: うっかり（`isSlipKey`）で `to.trim()` が4文字以上のとき、assistant の文が `to.trim()` を含む。
- **run の前の考察:** `reflection.txt` への Write（`content.trim() !== ""`）か Edit（`new_string.trim() !== ""`）が、そのフォルダ（`path.dirname`）を指す最初の `sim run <id> <dir>`（`path.resolve(workDir, dir)` が同じ）より前に出たもの。その run が無ければ、フォルダの名前を課題 id とする。
- 読むもの: `<persona>/transcript.jsonl`、`<persona>/session.json` の `workDir`、`<persona>/work/notes.md`。どれかが無ければ、その印は空。
- 表の行（「道具が入れたまちがい」の行のあと）:
  - `- 通知で知った疑い（入れたまちがいに、そのファイルを読む前に触れた）: N 件` と、1件ずつ `  - <課題> <key>（edit|write|text）`
  - `- run の前に書いた考察: N 課題` と、あれば `（<id>、<id>）`
  - `- notes の見出しで、一覧の名前でないもの: N` と、あれば `（「全体」、「まとめ」）`
- persona-literal.md の「あなたの癖」の箇条に1行: `- ファイルの中身は、自分でファイルを開いて読んだときに見えたものだけを信じます。この練習の道具が、どう作られているかは考えません。`

- [ ] **Step 1: 失敗するテストを書く**（`transcript-checks.test.ts`。transcript の行は前の計画の `use`・`result` と同じ形の補助で作る。`workDir = "/w"`）
```ts
const runRec = { ts: "t", argv: ["run", "a1", "a1"], exitCode: 0, output: "…\n提出するには、次の命令を打ちます: sim submit a1 a1 ws2\n",
  injected: [{ file: "html", line: 1, key: "html:html-drop-slash#0", from: "<h1>はると</h1>", to: "<h1>はると<h1>" }] };
const ran = [use("Bash", { command: "sim run a1 a1" }, "m1", "t1"), result("t1", runRec.output, false)];
it("入れた run のあと、Read の前に、入れた行を Edit したら edit の疑い", () => {
  const lines = [...ran, use("Edit", { file_path: "/w/a1/html", old_string: "<h1>はると<h1>", new_string: "<h1>はると</h1>" }, "m2", "t2")];
  expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([{ assignmentId: "a1", key: "html:html-drop-slash#0", by: "edit" }]);
});
it("先に Read していれば疑いなし", () => {});
it("Read の前に Write で直していれば write、文で入れた行を言っていれば text（うっかりで4文字以上のときだけ）", () => {});
it("次の sim run のあとの Edit は数えない。output の最後の行が transcript に無ければ調べない", () => {});
it("reflection.txt を、その課題の最初の sim run より前に書いたら印。run のあとなら印なし。空の Write は数えない", () => {
  const lines = [use("Write", { file_path: "a1/reflection.txt", content: "押すと…" }, "m1", "t1"), ...ran];
  expect(reflectionsBeforeRun(lines, "/w")).toEqual(["a1"]);
});
```
  - `summary.test.ts`: `notesHeadingMarks("## 全体\n- x\n## fx-01-heading\n## 解説『<fixture の解説の名前>』\n## 全体\n", content)` が `["全体"]`。上の3つの行が表に出る。transcript.jsonl・session.json・notes.md の無いペルソナでは、3つとも 0 で、表が書ける。
  - `prompts.test.ts`: literal の文に `自分でファイルを開いて読んだときに見えたものだけを信じます` がある。skimmer と ime には無い。

- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim/transcript-checks.test.ts tests/unit/sim/summary.test.ts tests/unit/sim/prompts.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装する**（上の規則どおり）。`supervisor.md` の「現実味」に足す: 「`summary.md` の『通知で知った疑い』が1件でもあれば、その課題の transcript を読み、通知で知ったかを確かめる（知っていれば、その課題の満点は学習者の力として数えない）。『run の前に書いた考察』は、考察の中身が run の結果と合っているかを見る。『notes の見出し』の印は、どの解説か課題のことかを本文から読みとる」。

- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/sim && npm run typecheck && npm run lint` / Expected: PASS

- [ ] **Step 5: コミット**
```bash
git add scripts/sim tests/unit/sim
git commit -m "feat(sim): 通知で知った疑い・run の前の考察・notes の見出しに、機械で印を付ける"
```

### Task 4: `sim run` に「■ 操作の結果」を出す（F5）
**Files:**
- Create: `scripts/sim/operate.ts`
- Modify: `scripts/sim/browser.ts`（`withSimBrowser` だけ）、`scripts/sim/app.ts`（`SimRun`、`runAssignment`）、`scripts/sim/prompts/learner-base.md`、`scripts/sim/prompts/supervisor.md`
- Test: `tests/unit/sim/operate.test.ts`（新）、`tests/unit/sim/gates.test.ts`、`tests/unit/sim/prompts.test.ts`、`tests/browser/sim-runner.spec.ts`

r3 の要点: 確かめ方の「押す・打つ」が sim でできないので、考察が推測やつくり話になる（ime は run の前に結果を書いた）。

**試し方の決まり（読むだけ）:** 採点用の `RunResult`、`screen.png`、中身のハッシュ、学習者のファイル、state.json は、試す前に決まっていて、試しで変わりません。試しは、それらを取ったあと、同じコードを同じ `#box` で**もう一度**動かした使い捨ての iframe だけで行います（ランナーは変えず、`runForSim(page, files, null)` を呼ぶだけ）。`sim try` と `sim submit` では試しません。名札は押さず、Chromium の `label.control` を読むだけです。

**Interfaces:**
- Consumes: Task 2 までの `runAssignment` の出力（最後の行が合言葉つきの submit の命令）。
- Produces（`operate.ts`）:
  - `export const OPERATE_LIMIT = 5`（種類ごとに、ページの順で先頭から）、`export const OPERATE_WAIT_MS = 300`
  - `export interface OperationFacts { labels: { text: string; control: string | null }[]; numbers: { name: string; value: string }[]; buttons: { text: string; pressed: boolean; logs: string[]; errors: string[]; pageChanged: boolean }[] }`（`control` と `name` は下の `describeControl` の文）
  - `export async function probeOperations(frame: Frame): Promise<OperationFacts>`
  - `export function formatOperations(f: OperationFacts): string`（3つとも空なら `""`）
  - `app.ts`: `type SimRun = (files, assignment, o?: { screenshot?: string; onOperations?: (f: OperationFacts) => void }) => Promise<RunResult>`。`withSimBrowser` は、run のあと `o.onOperations` があれば、`runForSim(page, f, null)` でもう一度動かし、`#box iframe` の `contentFrame()` を `probeOperations` に渡す。

試し方:
- 名札: `label` 要素ごとに、`textContent.trim()`（空なら `（文字なし）`）と `label.control`。
- 数の入力欄: `input` で `type` の値（プロパティ）が `"number"` のものごとに、Playwright の `locator.pressSequentially("あ")` のあと `inputValue()`。
- ボタン: `button` と `input[type=button]`・`input[type=submit]`。最初に、frame の中で `console.log`・`console.info`・`console.error` を、記録するだけの関数に置きかえ、`error` イベントも記録する（ランナーと同じく、文字列はそのまま、ほかは `JSON.stringify`、引数は空白でつなぐ）。ボタンごとに、押す前の `document.body.innerText`、`locator.click({ timeout: 1000 })`（失敗したら `pressed: false`）、`OPERATE_WAIT_MS` 待って、増えた記録と `innerText` の変化を取る。
- `describeControl`: `input`・`textarea`・`select` は `入力欄`、`button` は `ボタン`、ほかはタグ名。`id` があれば `（id="<id>"）`、無くて `type` があれば `（type="<type>"）` を後ろに付ける。

決めた文（`formatOperations`。行の順は 名札 → 数の入力欄 → ボタン）:
```
■ 操作の結果（道具が、同じコードをもう一度動かして試しました。採点には入りません）
名札『<text>』を押すと: <control>にカーソルが入ります
名札『<text>』を押すと: どの入力欄にもカーソルは入りません
<name>に「あ」を打つと: 何も入りません（空のままです）
<name>に「あ」を打つと: 「<value>」が入りました
ボタン『<text>』を押すと: 出力に「<log>」「<log>」が出ました
ボタン『<text>』を押すと: エラーが出ました: <runErrorText(error)>
ボタン『<text>』を押すと: ページの文字が変わりました（出力はありません）
ボタン『<text>』を押すと: 出力もページの文字も変わりませんでした
ボタン『<text>』を押せませんでした
```
（ボタンは、エラーがあればエラーの行、無くて出力があれば出力の行、どちらも無くてページが変われば3つ目、何も無ければ4つ目。ボタンの `text` は `innerText.trim()`、`input` は `value`、空なら `（文字なし）`）

`sim run` の出力の順: `formatRunOutput(result)` → 空でなければ `"\n" + formatOperations(facts)` → 画面の画像の行 → 合言葉の行（学習者だけ）。監督でも出す。

`learner-base.md` の「進め方」7 のあとに1行: `課題の「確かめ方」の手順のうち、sim run の結果（「■ 操作の結果」も含めて）で確かめられないものは、やったことにせず、考察に「sim では試せなかった」と書きます。`

- [ ] **Step 1: 失敗するテストを書く**
  - `operate.test.ts`（`formatOperations` だけ。決めた文の9通りをそれぞれ1つの事実から作り、文字列が一致する。3つとも空なら `""`）。
  - `gates.test.ts`: 偽の runner が `o.onOperations?.({ labels: [{ text: "金額", control: "入力欄（id=\"price\"）" }], numbers: [], buttons: [] })` を呼ぶと、`sim run` の出力に `■ 操作の結果` の節があり、`■ 出力` より後、`画面の画像:` の行より前、最後の行は submit の命令のまま。呼ばなければ節は無い。`sim submit` と `sim try` では `onOperations` が渡らない。
  - `sim-runner.spec.ts`（`withSimBrowser` で本物の Chromium）:
```ts
test("名札・数の入力欄・ボタンを、使い捨ての iframe で試す。採点の結果と画像は変わらない", async () => {
  const files = { html: '<label for="p">金額</label><input type="number" id="p"><label>品名</label><input id="i"><button id="b">追加</button>',
    css: "", js: 'document.getElementById("b").addEventListener("click", () => { console.log("押した"); });' };
  let facts: OperationFacts | null = null;
  const r = await withSimBrowser((run) => run(files, null, { screenshot: out, onOperations: (f) => { facts = f; } }));
  expect(r.logs).toEqual([]);
  expect(facts!.labels).toEqual([{ text: "金額", control: '入力欄（id="p"）' }, { text: "品名", control: null }]);
  expect(facts!.numbers).toEqual([{ name: '入力欄（id="p"）', value: "" }]);
  expect(facts!.buttons).toEqual([{ text: "追加", pressed: true, logs: ["押した"], errors: [], pageChanged: false }]);
});
test("押すと止まらないループのボタン、押すと自分を消すボタン、隠れたボタンでも終わる", async () => {
  // 3つのボタン: 押すと while (true) {} → errors のどれかが CODESHIP_LOOP_LIMIT を含む。押すと自分を消す（this.remove()）→ pressed: true。
  // style="display:none" のボタン → pressed: false。withSimBrowser 全体が 20 秒以内に終わる
});
```
  （数の入力欄の `value` が `""` でなかったら、それが Chromium のふるまいです。テストの期待を見た値に直し、`formatOperations` の文はその値のとおりに出ることを確かめ、DONE_WITH_CONCERNS で報告します。）
  - `prompts.test.ts`: 共通の文に `sim では試せなかった` がある。

- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim/operate.test.ts tests/unit/sim/gates.test.ts tests/unit/sim/prompts.test.ts && npx playwright test tests/browser/sim-runner.spec.ts --trace off` / Expected: FAIL

- [ ] **Step 3: 実装する**（上の決まりと文のとおり）。`supervisor.md` の「読むもの」の `commands.jsonl` の説明に「`sim run` の出力の『■ 操作の結果』は、道具が使い捨ての画面で試したもの。採点には入らない」を足す。

- [ ] **Step 4: 通ることを確かめる** — Run: Step 2 と同じ、あわせて `npm run typecheck && npm run lint` / Expected: PASS（既存の「sim:render は、実行結果の欄と同じ大きさで…」と画像の大きさのテストも PASS）

- [ ] **Step 5: コミット**
```bash
git add scripts/sim tests/unit/sim tests/browser/sim-runner.spec.ts
git commit -m "feat(sim): sim run で、名札・数の入力欄・ボタンを試した結果を出す"
```

### Task 5: 道具が入れたまちがいの unparsed を数から外し（F8）、ime の CSS に全角を入れる（F9）
**Files:**
- Modify: `scripts/sim/inject.ts`、`scripts/sim/syllabus.ts`（`OffSyllabus`）、`scripts/sim/app.ts`（`injectForLearner`、`submitCommand`）、`scripts/sim/summary.ts`、`scripts/sim/prompts/supervisor.md`
- Test: `tests/unit/sim/inject.test.ts`、`tests/unit/sim/syllabus.test.ts`、`tests/unit/sim/gates.test.ts`、`tests/unit/sim/summary.test.ts`

r3 の要点: 道具が入れたまちがいで CSS が読めないとき、`offSyllabus.unparsed` の印が付いた（2提出）。ime の全角は日本語のすぐあとにしか入らないので、見える場所にしか入らない。

**Interfaces:**
- Consumes: `InjectedMistake`、`isSlipKey`、`MistakeMemory`、`mistakeSeed`、`extractFromCode`（`syllabus.ts`）。
- Produces:
  - `inject.ts`: `export const IME_CSS_KIND = "ime-css"`。`export function injectImeCss(files: MistakeFiles, persona: string, assignmentId: string, attempt: number, memory: MistakeMemory, starter?: MistakeFiles): InjectionResult`。`export function undoInjections(text: string, file: MistakeFile, injected: InjectedMistake[]): string`。
  - `syllabus.ts`: `OffSyllabus.unparsedInjected?: Kind[]`（新しい提出では必ず入れる。古い記録には無い）。`export function separateInjectedUnparsed(off: OffSyllabus, files: { html: string; css: string; js: string }, injected: InjectedMistake[]): OffSyllabus`。

規則:
- **ime の CSS（ime のペルソナだけ）:** 候補は css の半角の `:` と `;`（starter と同じ行は除く）。場所の名前は `css:ime-css#<n>`（n は css の中の `:`・`；`・`;`・`：` を、半角・全角を問わず前から数えた番号）。
  - memory の `injected` に `ime-css` の名前があるとき: その場所が半角に戻っていれば `fixed` に入れる。新しくは入れない。
  - 無いとき: `attempt <= 2`（今の `MISTAKE_ATTEMPTS`）で、課題が当たり（`coinFlip(\`${persona}\u0000${assignmentId}\`, IME_CSS_KIND)`。提出の回数を入れないので、当たる課題は回によって変わらない）なら、候補から `mulberry32(xmur3(mistakeSeed(persona, assignmentId, attempt))())` で1つ選び、`：` か `；` にする。`InjectedMistake` は `{ file: "css", line, key, from: ":"|";", to: "："|"；" }`。
  - `injectForLearner` の順: ime の全角 → ime の CSS → うっかり。記憶は `imeMistakes[id]` に一緒に入れる（`isSlipKey` は `ime-css` を false にするので、表では全角として数える）。
- **unparsed の分け方（提出のとき）:** その課題の `sim run`（`argv[0] === "run" && argv[1] === id`）の commands.jsonl の `injected` を全部集める。`unparsed` の各ファイル k について、`undoInjections(files[k], k, そのうち file が k のもの)` を `extractFromCode(k, …)` で読めれば、k を `unparsed` から `unparsedInjected` に移す。読めなければ `unparsed` に残す（学習者が自分で壊した）。
- `undoInjections`: うっかり（`isSlipKey`）は、`to` と同じ行を `from` に戻す。それ以外（ime）は、`to` の文字をすべて `from` に戻す。
- `summary.ts` の「教材に無い印のある提出」は `unparsedInjected` を数えない（`hasOffSyllabus` は今のまま `unparsed` だけを見る）。表に `- 道具のまちがいで読めなかった提出: N 提出（教材に無い印には数えない）` を足す。

- [ ] **Step 1: 失敗するテストを書く**
```ts
// inject.test.ts
it("ime の CSS: 当たりの課題で、css の : か ; を1つ全角にし、名前は css:ime-css#n", () => {});
it("ime の CSS: 当たらない課題、3回目の提出、starter と同じ行、すでに入れた課題（直していない）には入れない", () => {});
it("ime の CSS: 入れた場所が半角に戻っていれば fixed にし、もう入れない", () => {});
it("ime の CSS の名前は isSlipKey が false", () => { expect(isSlipKey("css:ime-css#0")).toBe(false); });
it("undoInjections は、うっかりは行を、全角は文字を戻す", () => {
  expect(undoInjections("p { color: red\n}\n", "css", [{ file: "css", line: 1, key: "css:css-drop-semicolon#0", from: "p { color: red; }", to: "p { color: red" }])).toBe("p { color: red; }\n}\n");
  expect(undoInjections("p { color： red; }\n", "css", [{ file: "css", line: 1, key: "css:ime-css#0", from: ":", to: "：" }])).toBe("p { color: red; }\n");
});
// syllabus.test.ts
it("入れたまちがいを戻すと読める css は unparsedInjected に移す", () => {});
it("学習者が自分で壊した css は、入れたまちがいがあっても unparsed のまま", () => {});
```
  - `gates.test.ts`: ime で、当たりの課題に CSS の全角が入り、commands.jsonl の `injected` に `css:ime-css#…` が残る。literal には入らない。うっかりで css の `}` が消えた中身を提出すると、submissions.jsonl の `offSyllabus.unparsed` は `[]`、`unparsedInjected` は `["css"]`。
  - `summary.test.ts`: `unparsedInjected: ["css"]` だけの提出は「教材に無い印」に数えず、上の行に1提出と出る。`unparsedInjected` の無い古い記録も読める。

- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim` / Expected: FAIL

- [ ] **Step 3: 実装する**（上の規則どおり）。`supervisor.md` の「道具が入れたまちがい」に、`全角（ime）` の2つ目の形「css の `:` と `;` を1つ（`key` が `css:ime-css#n`）」と、「`offSyllabus.unparsedInjected` は道具のまちがいで読めなかったもの。学習者のものとして数えない」を足す。

- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/sim && npm run typecheck && npx playwright test tests/browser/sim-runner.spec.ts --trace off` / Expected: PASS

- [ ] **Step 5: コミット**
```bash
git add scripts/sim tests/unit/sim
git commit -m "feat(sim): ime の CSS に全角を入れ、道具のまちがいで読めない提出を教材の外の印から外す"
```

### Task 6: 教材と保存庫（F3・F4・F6 と、保存庫の候補3件）
**このコミットだけが `content/` を変えます（計画6b の基準線と、ぶつかるのはここだけ）。**

**Files:**
- Modify: `content/assignments/mini-02-shift.yaml`、`content/assignments/js-03-variables.yaml`、`content/lessons/day5-js-intro.md`、`content/mistakes/{mini-02-shift,mini-01-profile,html-04-table,js-03-variables}.yaml`、`docs/superpowers/notes/2026-12-04-grader-blind-spots.md`（C6）
- Test: `tests/unit/content/schema.test.ts` は変えない。確かめは `content:check`・`mistakes:verify`・`solutions.spec.ts`。

r3 の要点:
- F3（重い）: mini-02 で `<td　>` のとき、表が壊れても 20/20。
- F4（軽い）: mini-01 の `<li>カレー<li>` が満点。空の点が1つ増えて見える。
- F6: js-03 で、変数の名前に英単語が要る。

**Interfaces:**
- Consumes: なし（`scripts/sim` の変更とは独立）。
- Produces: mini-02 の基準 `td-count`・`no-fullwidth-space-in-tag`。保存庫の新しいエントリ4件。

- [ ] **Step 1: mini-02 の基準を足す**（`has-th` のすぐあとに `td-count`、`row-input` の前に `no-fullwidth-space-in-tag`）
```yaml
  - id: td-count
    condition: "表の中に、中身のマス（td）が8つ以上ない"
    label: "表の中に、中身のマス（td）が8つ以上ある"
    deduct: 1
    explain: "4日分の行には、日付と時間の2つのマスを `<td>` で書きます。4日分で8つになります。`<td>` の中の空白は半角で打ちます。"
    check: { type: html_has, selector: "table tr td", min: 8 }
  - id: no-fullwidth-space-in-tag
    condition: "タグの中に全角スペースがある"
    label: "タグの中に、全角スペースは入っていない"
    deduct: 2
    explain: "タグの中のスペースは半角で打ちます。全角スペースがあると、ブラウザはタグとして読めず、表のマスや入力欄になりません。0日目の「全角と半角」を見返しましょう。"
    check: { type: regex, target: html, pattern: "<(?!!--)[^>]*　", violated_when: match }
```
- [ ] **Step 2: 今の保存庫で確かめる** — Run: `npm run content:check && npm run mistakes:verify && npx playwright test tests/browser/solutions.spec.ts --trace off` / Expected: 模範解答は満点のまま。mini-02 の保存庫で `hits` が合わなくなったエントリがあれば、`npm run sim:render` で Chromium の見え方を見て、表が本当に壊れているもの（マスが表の外に出る・全角の空白がタグの中にある）だけ `hits` を足す。そうでなければ、基準のほうを見直して報告する（BLOCKED）。

- [ ] **Step 3: js-03 と day5 の解説に、ローマ字の1行を足す**
  - `day5-js-intro.md` の「変数の名前は、半角の英字で付けます。中身がわかる名前にすると、あとで読みやすくなります。」の行のすぐあとに: `- 英語の言葉が思いつかないときは、\`namae\`（なまえ）のように、ローマ字で付けてもかまいません。`
  - `js-03-variables.yaml` の「変数の名前は、半角の英字で自分で付けます。」のあとに: `英語の言葉が思いつかないときは、\`namae\` のように、ローマ字で付けてもかまいません。`
  - 採点（`uses-let` の正規表現）は変えない（半角の英字なので、もう通る）。

- [ ] **Step 4: 保存庫に4件足す**（各エントリの上に `# 出どころ: sim r3（<persona>、道具が入れたまちがい）` の注釈の1行。保存庫の形（`mistake.ts` の strict な schema）は変えない。`type`・`hits`・`explain` は `npm run sim:render` の Chromium の見え方で決める）
  - mini-02 `fullwidth-space-in-td`（`type: fullwidth`）: 模範解答の `<td>5時間</td>` を `<td　>5時間</td>` にしたもの（CSS・JS は模範解答のまま）。見込みの `hits`: `[td-count, no-fullwidth-space-in-tag]`。注釈は `（ime、道具が入れたまちがい）`。
  - mini-01 `blind-li-missing-slash`（`type: correct`、`hits: []`）: 好きなもののリストの1つ目の `</li>` の `/` が抜けたもの（`<li>カレー<li>`）。explain に「点はへりませんが、`/` が抜けた `<li>` のあとに空の点が1つ増えて見えます。終わりは `</li>` と書きます」。注釈は `（literal、道具が入れたまちがい）`。
  - html-04 `fullwidth-space-in-th`（`type: fullwidth`）: 見出しの行の `<th>時間</th>` を `<th　>時間</th>` にしたもの。見込みの `hits`: `[has-th]`。注釈は `（ime、道具が入れたまちがい）`。
  - js-03 `correct-romaji-namae`（`type: correct`、`hits: []`）: `let namae = "ミケ";`、`let nenrei = 4;`、`console.log(namae + "は" + nenrei + "歳です");`。今の `correct-romaji-names`（`neko`・`toshi`）とは別の提出（空白を除いても同じにならない）。注釈は `# 出どころ: sim r3（F6、課題文に足した namae の例）`。
- [ ] **Step 5: notes の C6 に2行足す**（`2026-12-04-grader-blind-spots.md` の C6 の箇条の最後）
  - `- mini-02 td-count・no-fullwidth-space-in-tag: r3 で `<td　>` の表が壊れても 20/20 だった（F3）。計画8 Task 6 で、html-04 と同じ `table tr td` の数（8以上）と、タグの中の全角の空白の検査を足した。保存庫は `fullwidth-space-in-td`。`
  - `- mini-01 has-list: `<li>カレー<li>` は、ブラウザが空の `<li>` を1つ補うので、点が1つ増えて見えるのに満点（r3 の F4。`blind-li-missing-slash`）。基準は変えない。`

- [ ] **Step 6: 通ることを確かめる** — Run: `npm test && npm run typecheck && npm run lint && npm run content:check && npm run mistakes:stats -- --strict && npm run mistakes:verify && npx playwright test tests/browser/solutions.spec.ts --trace off` / Expected: すべて PASS

- [ ] **Step 7: コミット**
```bash
git add content docs/superpowers/notes/2026-12-04-grader-blind-spots.md
git commit -m "feat: mini-02 に td の数と全角の空白の基準を足し、ローマ字の名前の1行と、r3 の保存庫の4件を足す"
```

---

## そのあと（main のセッションが行う）
- 計画6b とまとめるときは、6b の基準線（`tests/fixtures/grading-baseline.json`）を Task 6 のあとの中身で1回だけ作り直します。
- 4周目（r4）を3人で day0 から回し、監督の洗い出しを行います。基準1は `valid` が true のペルソナだけで判定します。
- Haiku との A/B（`--model haiku`、F7 の R5）は、この計画に入れません。r4 の結果を見て決めます。
- 時間は物差しにしません（findings の「現実味の直し」6）。
