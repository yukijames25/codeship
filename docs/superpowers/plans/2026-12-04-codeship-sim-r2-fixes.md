# AI 学習者 2周目の直し（計画7）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 2周目（r2）の監督の洗い出し（`sim-runs/r2/findings.md`、Git の対象外）で見つかった道具・ペルソナ・画面・課題文の問題（F1、F3〜F9）と、現実味の直し R1・R3・R5 を入れて、3周目（r3）で基準1を判定できる状態にします。

**Architecture:**
- 関所は「形」ではなく「ふるまい」に結びます。`sim try` と `sim run` が毎回ちがう合言葉つきの次の命令を出し、学習者モードの `assignment` と `submit` は、いちばん新しい合言葉が無ければ断ります。同じシェルからの2回目の `sim` も、その場で断ります。
- まちがいを入れる層（`inject.ts`）を全ペルソナに広げます。規則は ime と同じです（種で決まる、最初のコードの行には入れない、直したあとは入れない、3回目の提出からは入れない）。
- 画面の直し（F6 `label`、F7 `writeIn` の複数）は `src/` に入れ、どちらも省略できる形にします。計画6（2週目の教材、未取り込み）の YAML とテストは、そのまま通ります。
- 道具の直しは `scripts/sim/` だけで行い、課題に固有のコードは書きません。

**Tech Stack:** TypeScript、tsx、Vitest、Playwright（Chromium）、zod、Next.js（App Router）、Claude Code `claude -p` 2.1.336。

**Spec:** `docs/superpowers/specs/2026-12-04-learner-sim-design.md`（§4.1、§4.2、§4.3、§5、§5.5、§6）と、r2 の findings（`sim-runs/r2/findings.md`。Git の対象外なので、各 Task に要点を写しました）。

## Global Constraints
- ¥0。DB・SQL の変更なし（`label` は jsonb の judgments に入るだけで、列は増やしません）。新しい npm 依存なし。iframe の sandbox は `allow-scripts` だけ。
- `scripts/sim/` に、内容に固有のコード（課題 id、日の番号、課題の数）を書きません。
- Playwright は必ず `--trace off`。`playwright install` はしません。
- 模範解答（`tests/fixtures/solutions`）は満点のまま。`mistakes:verify`、`mistakes:stats --strict`、`content:check` を通します。
- 保存庫は計画ごとに増やします。採点か課題ページの中身を変えた課題（今回は mini-01 の `write_in`）には、検証済みの新しい間違いを1件以上足します（Task 8）。`label` は表示だけなので対象外です。
- 学習者向けの文はやさしい日本語の です・ます体。用語は解説と同じ（実行結果、出力、HTML / CSS / JS タブ）。
- `src/app/**` を触るときは、先に `node_modules/next/dist/docs/` の関係する案内を読みます。
- 監督とメンター（`SIM_PERSONA` なし）は、合言葉も同じシェルの判定も、まちがいの注入も受けません。
- ドキュメントに本物のメールアドレスを書きません。
- 計画6（`plan-6`、未取り込み）と、修正なしでまとまること: `label` の無い基準と、`write_in: html` のような1つだけの YAML は、今までどおり通ります。`Assignment.writeIn` の型（`FileKind`）は変えません。

## Review Focus
1. **合言葉の流れで、学習者が先に進めなくなること。** どの断り（合言葉なし・古い合言葉・同じシェル・try の前・run の前）の文も、最後の行が `次の命令を打ちます: sim …` で、その命令をそのまま打てば進めること。→ Task 2 の「断りの文はどれも、そのまま打てる次の命令で終わる」。
2. **古い提出の表示。** `label` の無い、保存済みの judgments（DB の jsonb）が、今までどおり `condition` で出ること。→ Task 7 の「label の無い古い判定は condition を出す」。
3. **まちがいの注入が、関係ないところに効くこと。** `SIM_PERSONA` なし、最初のコードだけのファイル、ファイルの最後の `}` には何もしない。→ Task 4 の各テスト。
4. **計画6とのまとまり。** 1つだけの `write_in` と `label` の無い基準が読め、`writeIn` を1つだけ持つ `Assignment` のテスト用の値が型検査を通ること。→ Task 7・Task 8 の schema のテストと `npm run typecheck`。
5. **古い記録を読むこと。** `deniedAttempts` の無い古い status.json、`model` が `"sonnet"` の古い session.json を、`sim:summary` と `resume`・`continue` が読めること。→ Task 1・Task 9 のテスト。

---

### Task 1: 違反と断られた試みを分け、並列の Bash を違反にする（F1 の (3)(4)）
**Files:**
- Modify: `scripts/sim/learner/transcript.ts`、`scripts/sim/learner/run-learner.ts`（`LearnerStatus`、最後の1行）、`scripts/sim/summary.ts`、`scripts/sim/prompts/supervisor.md`
- Test: `tests/unit/sim/learner.test.ts`、`tests/unit/sim/summary.test.ts`

r2 の要点: `literal` は 19 回、`ime` は 14 回、1つの発言（同じ `message.id`）で Bash を2つ以上出し、try の結果を読む前に課題を開いていた。違反に数えていなかった。また、`valid` が「断られた試み」と「実行された違反」を区別していない。

**Interfaces:**
- Produces: `scanTranscript(lines: string[], workDir: string): { toolCalls: number; violations: Violation[]; deniedAttempts: Violation[]; valid: boolean }`（`denied: number` を置きかえる）。`LearnerStatus` は `denied` のかわりに `deniedAttempts: Violation[]`。`PersonaStats.deniedAttempts: number`。

- [ ] **Step 1: 失敗するテストを書く**（`learner.test.ts` の `describe("scanTranscript")`。`use()` に `messageId` と、`result(id, text, isError)` の行を作る補助を足す）
```ts
it("同じ message.id に Bash が2つ以上なら、違反1件（sim どうしでも）", () => {
  const r = scan(use("Bash", { command: "sim try day1-html 1" }, "m1"), use("Bash", { command: "sim assignment html-01-heading" }, "m1"));
  expect(r.violations).toHaveLength(1);
  expect(r.violations[0].reason).toContain("同じ発言");
  expect(r.valid).toBe(false);
});
it("別の message.id なら、並列の違反ではない", () => {
  expect(scan(use("Bash", { command: "sim course" }, "m1"), use("Bash", { command: "sim course" }, "m2")).violations).toEqual([]);
});
it("許可で断られた呼び出しは deniedAttempts に入り、violations と valid には効かない", () => {
  const r = scan(use("Bash", { command: "cat x" }, "m1"), result("t-last", "Permission to use Bash has been denied", true));
  expect(r.violations).toEqual([]);
  expect(r.deniedAttempts).toHaveLength(1);
  expect(r.valid).toBe(true);
});
it("結果の無い（途中で止まった）呼び出しは、実行されたものとして見る", () => {
  expect(scan(use("Bash", { command: "ls" }, "m1")).violations).toHaveLength(1);
});
```
`summary.test.ts`: `deniedAttempts` を持つ status.json では `deniedAttempts` の数、`denied: 3` だけの古い status.json では 3、どちらも無ければ 0。`valid` は `violations` だけで決まる。

- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim/learner.test.ts tests/unit/sim/summary.test.ts` / Expected: FAIL（`deniedAttempts` が undefined）

- [ ] **Step 3: 実装する**
  - `tool_use.id` と `tool_result.tool_use_id` を対にします。結果が `is_error` で `DENIED_TEXT` に当たる呼び出しは `deniedAttempts` に入れます（理由は `checkToolUse` の理由、無ければ「許可で断られた」）。それ以外で `checkToolUse` が理由を返したものが `violations` です。
  - assistant の行の `message.id` ごとに、断られていない Bash を数えます。2つ以上なら、その発言で違反を1件だけ足します: `{ tool: "Bash", input: <命令を改行でつないだもの>, reason: "同じ発言で Bash を2つ以上出した（結果を読む前に次を打った）" }`。
  - `run-learner.ts` の最後の1行は `…（道具 N 回・違反 V・断られた試み D）`。
  - `summary.ts` の表に `- 断られた試み（許可で止まった。違反には数えない）: N 件` を足します。
  - `supervisor.md` の「読むもの」の `status.json` の説明を「`violations`（実行された違反。`valid` はこれだけで決まる）と `deniedAttempts`（許可で止まった試み）」にします。

- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/sim` / Expected: PASS

- [ ] **Step 5: コミット**
```bash
git add scripts/sim/learner/transcript.ts scripts/sim/learner/run-learner.ts scripts/sim/summary.ts scripts/sim/prompts/supervisor.md tests/unit/sim/learner.test.ts tests/unit/sim/summary.test.ts
git commit -m "fix(sim): 実行された違反と断られた試みを分け、同じ発言の Bash 2つ以上を違反にする"
```

### Task 2: 合言葉の関所・同じシェルの2回目・課題の最後の run の命令（F1 の (1)(2)、F8）
**Files:**
- Modify: `scripts/sim/app.ts`、`scripts/sim/state.ts`、`scripts/sim/learner/claude-args.ts`（`wrapperScript`）、`scripts/sim/assignment-text.ts`、`scripts/sim/summary.ts`（`REFUSAL_LABELS`）、`scripts/sim/prompts/learner-base.md`、`scripts/sim/prompts/supervisor.md`
- Test: `tests/unit/sim/gates.test.ts`、`tests/unit/sim/learner.test.ts`（`wrapperScript`）、`tests/unit/sim/prompts.test.ts`

r2 の要点: skimmer は8課題すべて `sim try …; sim assignment …` で、try の結果を読む前に課題を開いた（F1）。課題の出力に `sim run` の打ち方が無く、3人とも最初は引数なしで失敗した（F8）。`--safe-mode` では hooks が効かず、許可の規則は前方一致だけなので、止めるのは sim 側です。

**同じシェルの判定は使えることを確かめました（計画を書くとき、2.1.336 の `claude -p --safe-mode --restricted --permission-mode dontAsk`、PATH は bin だけ）:** 1回の Bash で `simw; simw` とつないだ2つは同じ `$PPID`（22983）、別の Bash 呼び出しは別の `$PPID`（23014）でした。並列の呼び出しは別のシェルなので、この判定では止まりません（合言葉と Task 1 が受け持ちます）。PID の使い回しで誤って断らないよう、`/proc/<pid>/stat` の開始時刻（22番目の欄）と組にします。

**Interfaces:**
- Consumes: なし
- Produces:
  - `state.ts`: `SimState.passes: { assignment: string | null; submit: Record<string, { value: string; hash: string }> }`、`SimState.lastShell: string | null`。`REFUSAL_KINDS` に `"assignment-pass"`、`"submit-pass"`、`"same-shell"` を足す。
  - `app.ts`: `SimDeps.newPass?: () => string`（既定は `randomPass()`）、`SimDeps.shellKey?: string | null`。`export const PASS_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"`、`export function randomPass(): string`（3文字、`crypto.randomInt`）、`export function shellKeyOf(pid: string | undefined, readStat?: (pid: string) => string | null): string | null`（`"<pid>:<開始時刻>"`。読めなければ null）。
  - 命令の形: `sim assignment <課題> [合言葉]`、`sim submit <課題> <フォルダ> [合言葉]`。
  - `wrapperScript` に `export SIM_SHELL_PID="$PPID"` の行。`depsFromEnv` は `shellKey: shellKeyOf(env.SIM_SHELL_PID)`。

決めた文（学習者モードだけ。`<pass>` は合言葉）:
- `sim try`: 新しい合言葉を `passes.assignment` に入れ、最後の行に `課題を開くには、次の命令を打ちます: sim assignment <id> <pass>`。`<id>` は、その解説と同じ日の課題のうち、コースの順で最初の、まだ満点でない課題。無ければ `課題を開くときの合言葉: <pass>（sim assignment <課題の名前> <pass>）`。
- `sim assignment`（全モード、F8）: 最後の行を `書いたら、次の命令で動かします: sim run <id> <id>` にする。
- `sim run`: 新しい合言葉を `passes.submit[id] = { value, hash }`（hash は今の中身）に入れ、最後の行に `提出するには、次の命令を打ちます: sim submit <id> <dir> <pass>`（`<dir>` は学習者が書いたまま）。
- 断り（どれも最後の行が `次の命令を打ちます: sim …`）:
  - `assignment-pass`（なし）: `課題を開くには、合言葉が要ります。合言葉は、sim try の結果の最後に出ます。` ／（古い・ちがう）: `この合言葉は古いか、ちがいます。いちばん新しい sim try の結果の最後に出た命令を、そのまま打ちます。` → 次の命令は `sim try <その日の「動かしてみる」のある最初の解説> 1`。
  - `submit-pass`（なし）: `提出するには、合言葉が要ります。合言葉は、sim run の結果の最後に出ます。` ／（古い・ちがう）: `この合言葉は古いか、ちがいます。いちばん新しい sim run の結果の最後に出た命令を、そのまま打ちます。` → `sim run <id> <dir>`。
  - `same-shell`: `sim の命令は、1回に1つだけ打ちます。この命令は動かしませんでした。前の命令の結果を読んでから、この命令だけを、もう一度打ちます。` → `sim <argv をそのまま>`。
- 判定の順: `same-shell`（dispatch の最初）→ 今の `assignment-before-try` → `assignment-pass`。submit は 今の `submit-before-run`（中身が `passes.submit[id].hash` と同じか）→ `submit-pass`。合言葉は使っても消えません（考察だけを書きかえた出し直しは、同じ合言葉で通る）。古くなるのは、次の try / run のときだけです。

- [ ] **Step 1: 失敗するテストを書く**（`gates.test.ts`。`makeDeps` に `newPass` の列（`["aaa","bbb",…]`）と `shellKey` を渡せるようにする）
```ts
it("try の出力の最後に、合言葉つきの assignment の命令が出る", async () => {
  const out = await run(deps, ["try", "day3-multi", "1"]);
  expect(lastLine(out)).toBe("課題を開くには、次の命令を打ちます: sim assignment fx-03-multi aaa");
});
it("合言葉なし・古い合言葉の assignment は断る。新しい合言葉なら開ける", async () => { /* refused: "assignment-pass" ×2、3回目は exitCode 0 */ });
it("assignment の出力は sim run <id> <id> で終わる（監督も同じ）", async () => { /* persona null でも */ });
it("run の出力の最後に、合言葉つきの submit の命令が出る。合言葉なし・古い合言葉の submit は断る", async () => {});
it("考察だけ書きかえた出し直しは、同じ合言葉で通る", async () => {});
it("同じ shellKey で続けた2回目は same-shell で断り、動かさない。shellKey がちがえば通る", async () => {});
it("断りの文はどれも、そのまま打てる次の命令で終わる", async () => {
  // 5種の断りそれぞれで: lastLine(out) が /^次の命令を打ちます: sim / に合い、その命令を打つと exitCode 0（または次の段に進む）
});
it("監督（persona なし）は合言葉なしで assignment と submit ができ、出力に合言葉の行は無い", async () => {});
```
`learner.test.ts`: `wrapperScript` に `export SIM_SHELL_PID="$PPID"` がある。`shellKeyOf("123", () => "123 (bash) S 1 " + "0 ".repeat(17) + "4567 …")` が `"123:4567"`、読めなければ null、`undefined` なら null。`prompts.test.ts`: 共通の文に「合言葉」がある。

- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim/gates.test.ts tests/unit/sim/learner.test.ts tests/unit/sim/prompts.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装する**（上の Interfaces と文のとおり）。あわせて:
  - `HELP_TEXT` の命令の行を `sim assignment <課題の名前> <合言葉>`、`sim submit <課題の名前> <フォルダ> <合言葉>` にし、順番の決まりに「合言葉は、sim try と sim run の結果の最後に出ます。そこに出た命令を、そのまま打ちます」を足す。
  - `learner-base.md` の「進め方」4・5・7・8 を、出力の最後に出る命令をそのまま打つ流れに直す。
  - `summary.ts` の `REFUSAL_LABELS` に `課題の合言葉`、`提出の合言葉`、`同じシェルの2回目` を足す。`supervisor.md` の `refused` の説明にも足す。
  - 今の `gates.test.ts` の、submit・assignment を合言葉なしで打っているテストを、合言葉つきに直す。

- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/sim && npm run typecheck` / Expected: PASS

- [ ] **Step 5: コミット**
```bash
git add scripts/sim tests/unit/sim
git commit -m "feat(sim): 合言葉と同じシェルの判定で、結果を読む前の次の命令を止める"
```

### Task 3: `sim run` が画面の画像を書く（F5）
**Files:**
- Modify: `scripts/sim/browser.ts`（`screenshotRun` と `RESULT_PANE` をここへ移す）、`scripts/sim/render.ts`（移したものを re-export）、`scripts/sim/app.ts`（`SimRun`、`runAssignment`）、`scripts/sim/prompts/learner-base.md`
- Test: `tests/unit/sim/gates.test.ts`、`tests/browser/sim-runner.spec.ts`

r2 の要点: `sim run` が文字だけを返すので、css-02 の考察で3人とも課題文の「文字が色のはしにくっついて」を写した。Read は画像を読めます。

**Interfaces:**
- Consumes: Task 2 の `sim run` の出力の最後の行（合言葉つきの submit の命令）。
- Produces: `type SimRun = (files: TryFiles, assignment: Assignment | null, o?: { screenshot?: string }) => Promise<RunResult>`。`withSimBrowser` は `o.screenshot` があれば `screenshotRun(page, files, assignment, o.screenshot)`（584×248）で動かす。`render.ts` は `export { RESULT_PANE, screenshotRun } from "./browser"`（browser ↔ render の循環を作らない）。

- [ ] **Step 1: 失敗するテストを書く**
  - `gates.test.ts`: `sim run fx-01-heading fx-01-heading` で、偽の runner に渡った `o.screenshot` が `path.join(work, "fx-01-heading", "screen.png")`。出力に `画面の画像: fx-01-heading/screen.png（ファイルを読む道具で開くと、実行結果の画面が見られます）` があり、その行は submit の命令の行より前。
  - `sim-runner.spec.ts`: `withSimBrowser((run) => run({ html: "<h1>a</h1>", css: "", js: "" }, null, { screenshot: out }))` のあと、`out` の PNG の IHDR（16〜23 バイト目）が幅 584・高さ 248。
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim/gates.test.ts && npx playwright test tests/browser/sim-runner.spec.ts --trace off` / Expected: FAIL
- [ ] **Step 3: 実装する**。`runAssignment` は `<dir>/screen.png` に書く（学習者のファイル `html` `css` `js` `reflection.txt` は読むだけで、画像は採点にも中身のハッシュにも入れない）。`learner-base.md` の「進め方」7 に「`sim run` のあと、画面の画像を開いて見た目を確かめます」を足す。
- [ ] **Step 4: 通ることを確かめる** — Run: Step 2 と同じ / Expected: PASS（既存の「sim:render は、実行結果の欄と同じ大きさで…」も PASS）
- [ ] **Step 5: コミット**
```bash
git add scripts/sim tests/unit/sim/gates.test.ts tests/browser/sim-runner.spec.ts
git commit -m "feat(sim): sim run で実行結果の画面を screen.png に書く"
```

### Task 4: 全ペルソナに見えにくいうっかりを入れる（R1）と、ime の指示文（F4）
**Files:**
- Modify: `scripts/sim/inject.ts`、`scripts/sim/app.ts`（`injectForPersona` → `injectForLearner`）、`scripts/sim/state.ts`、`scripts/sim/summary.ts`、`scripts/sim/prompts/persona-ime.md`、`scripts/sim/prompts/supervisor.md`
- Test: `tests/unit/sim/inject.test.ts`、`tests/unit/sim/gates.test.ts`、`tests/unit/sim/prompts.test.ts`、`tests/browser/sim-runner.spec.ts`

r2 の要点: 24 提出すべて1回目で満点で、学習者はまだ強すぎる（現実味の直し 1）。ime の8か所はどれもすぐ見える形で、ime の指示文が全角の仕組みを教えていたので、Read 0 回でエラー文から言い当てた（F4）。

**Interfaces:**
- Consumes: Task 2 の `isLearner`、Task 3 の `runAssignment`。
- Produces（`inject.ts`）:
  - `export const SLIP_KINDS = ["css-drop-brace", "css-drop-semicolon", "html-drop-slash", "html-h1-hl", "html-ideographic-space"] as const; export type SlipKind`
  - `export interface SlipMemory { kind: SlipKind; file: MistakeFile; key: string; after: string; fixed: boolean }`（`after` は変えたあとの行）
  - `export function injectSlip(files: MistakeFiles, seed: string, memory: SlipMemory | null, starter?: MistakeFiles): { files: MistakeFiles; injected: InjectedMistake | null; memory: SlipMemory | null }`
  - うっかりの `InjectedMistake` は `key: "<file>:<kind>#<n>"`、`from` = 元の行、`to` = 変えた行（ime と同じ形。監督と Task 6 が読む）。
  - `SimState.slips: Record<string, SlipMemory>`（課題 id ごと）。`PersonaStats` の `imeInjected`・`imeFixed` に、`slipsInjected: number`・`slipsFixed: number` を足す。

規則:
- 候補（最初のコードと同じ行は除く）と変え方:
  - `css-drop-brace`: css の `}` を消す。ファイルで最後の `}`（あとに空白しか無い）は除く（Chromium が閉じてくれて、何も変わらないため）。
  - `css-drop-semicolon`: css の `;` のうち、次の空白でない文字があって `}` でないものを消す。
  - `html-drop-slash`: `</h1>`〜`</h6>`、`</li>`、`</ul>`、`</ol>`、`</a>`、`</span>`、`</div>`、`</button>` の `/` を消す（大文字小文字は問わない。`</p>` は見え方がほぼ変わらないので除く）。
  - `html-h1-hl`: 開始タグ `<h1`（あとが `>` か空白）の `1` を `l` にする。
  - `html-ideographic-space`: 開始タグの名前のすぐあとの半角空白を U+3000 にする。空白の無い `<name>` は `>` の前に U+3000 を入れる。
- 候補をファイル（html → css）と位置の順に並べ、種から決まる疑似乱数で1つ選ぶ（`mulberry32(xmur3(seed))`）。課題ごとに入れるのは1つだけです。
- 記憶がある（`fixed: false`）とき: ファイルのどこかの行が `after` と同じなら何もしない。無ければ `fixed: true` にする（学習者が直した）。`fixed: true` なら、その課題にはもう入れない。
- 3回目の提出からは入れない（ime と同じ `IME_MISTAKE_ATTEMPTS`。名前を `MISTAKE_ATTEMPTS` にする）。種は `mistakeSeed(persona, id, attempt)`。
- 順番: ime の全角を先に、うっかりをあとに入れる。`SIM_PERSONA` なしでは、何も読まず何も書かない。js には入れない（例が HTML と CSS だけのため）。

`persona-ime.md` は仕組みと記号を消し、次の趣旨にします: 「キーボードの入力の切りかえを、よく忘れます。打った文字が、ときどき思ったのとちがっていますが、ふだんは気づきません。実行結果や提出の結果がおかしいときは、ファイルを開いて見直します。直すとき、気づいた1か所だけを直して、ほかを残すことがあります。」

- [ ] **Step 1: 失敗するテストを書く**（`inject.test.ts`）
```ts
it.each([
  ["css-drop-brace", { css: "h1 { color: red; }\np { color: blue; }\n" }, "h1 { color: red; \np { color: blue; }\n"],
  ["css-drop-semicolon", { css: "p { color: red; padding: 8px; }\n" }, "p { color: red padding: 8px; }\n"],
  ["html-drop-slash", { html: "<h1>ゆき</h1>\n" }, "<h1>ゆき<h1>\n"],
  ["html-h1-hl", { html: "<h1>ゆき</h1>\n" }, "<hl>ゆき</h1>\n"],
  ["html-ideographic-space", { html: "<p>やあ</p>\n" }, "<p　>やあ</p>\n"],
])("%s だけが候補なら、決まった形に変える", (kind, files, expected) => { /* 候補がその1つになる files と種で */ });
it("同じ種なら同じ場所を選ぶ。種がちがえば、ちがう場所を選ぶことがある", () => {});
it("最初のコードと同じ行と、ファイルの最後の } には入れない", () => {});
it("直していなければ何もしない。直したら fixed になり、そのあとは入れない", () => {});
```
`gates.test.ts`（偽の runner）: literal で1回目の run にうっかりが入り `commands.jsonl` の `injected` に残る。3回目の提出の前の run では入らない。persona なしでは入らない。ime では全角とうっかりの両方が入りうる。`prompts.test.ts`: ime の文に `全角`、`半角`、`U+3000`、`日本語入力`、`IME_TARGETS` の全角の記号のどれも無い（今の「共通部分のあとにペルソナが続く」の `toContain("全角")` は、ime の別の言葉に直す）。`sim-runner.spec.ts`: 模範解答に literal の種でうっかりを入れて動かすと、満点でない課題が1つ以上ある。

- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim` / Expected: FAIL
- [ ] **Step 3: 実装する**（上の規則どおり）。`summary.ts` の表の行を `- 道具が入れたまちがい: 全角 N か所（直した M）、うっかり K 件（直した L）` にする。`supervisor.md` の「道具が入れた全角（ime のペルソナ）」を「道具が入れたまちがい（全ペルソナ）」にし、うっかりの5種と、`injected` の `from` → `to` が行ごとであることを足す。
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/sim && npx playwright test tests/browser/sim-runner.spec.ts --trace off` / Expected: PASS
- [ ] **Step 5: コミット**
```bash
git add scripts/sim tests/unit/sim tests/browser/sim-runner.spec.ts
git commit -m "feat(sim): 全ペルソナに見えにくいうっかりを入れ、ime の指示文から仕組みを消す"
```

### Task 5: ペルソナの自分の情報（F9）と、skimmer の目次のコード（F3）
**Files:**
- Modify: `scripts/sim/prompts/persona-{literal,skimmer,ime}.md`、`scripts/sim/lesson-text.tsx`（`formatLessonToc`）、`scripts/sim/app.ts`（`skim-limit` の文）
- Test: `tests/unit/sim/prompts.test.ts`、`tests/unit/sim/gates.test.ts`

r2 の要点: 自分の情報が無く「自分の◯◯」を試せず、名前は3人とも「ゆき」（F9、F2）。skimmer は本文を1節も読まず、目次がコードを全部見せていた（F3）。

**Interfaces:**
- Produces: 各ペルソナの文に `## あなたのこと` の節と、`- 名前: `、`- 好きなもの: `（3つを「、」で）、`- 好きな色: ` の3行。`lesson-text.tsx` に `export const TOC_CODE_LINES = 3`。

- [ ] **Step 1: 失敗するテストを書く**
  - `prompts.test.ts`: 3人それぞれに `- 名前: ` の行がある。3人の名前はちがい、どれも「ゆき」でない。`- 好きなもの: ` は3つ。`- 好きな色: ` がある。literal には今の「例に出てくる値（名前、数、文章）は、自分の言葉に変えずに、そのままコピーします」が残っている。
  - `gates.test.ts`: 5行のコードの節がある解説で、skimmer の目次はそのコードの1〜3行目を出し、4・5行目を出さず、`…（あと 2 行。続きは節の本文にあります）` を出す。3行以下のコードは全部出し、この行は出さない。literal の目次にはコードが出ない（今のまま）。
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim/prompts.test.ts tests/unit/sim/gates.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装する**
  - 名前・好きなもの・好きな色: literal「はると／カレー、ねこ、サッカー／青」、skimmer「みお／ケーキ、まんが、テニス／ピンク」、ime「そうた／ラーメン、電車、ゲーム／みどり」。共通の1文「課題で、あなたの名前や好きなものを書くときは、ここに書いてあることを使います。」を足す。literal だけは「課題に『あなたの◯◯』とはっきり書いてあるときだけ使います。そうでなければ、例の値をそのまま写します。」にする。
  - 目次のコードは、コードの囲みと「動かしてみる」の各タブごとに、はじめの `TOC_CODE_LINES` 行だけを囲みに入れ、残りがあれば囲みのすぐあとに上の1行を出す。節の本文（`sim lesson <id> <節>`）は今のまま全部出す。
  - persona-skimmer.md の「目次に、見出しとコードが出ます」と、`skim-limit` の文の「目次とコードは見られます」を「コードのはじめ」に直す。
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/sim` / Expected: PASS
- [ ] **Step 5: コミット**
```bash
git add scripts/sim tests/unit/sim
git commit -m "feat(sim): ペルソナに自分の情報を持たせ、skimmer の目次はコードのはじめだけにする"
```

### Task 6: 出どころの印を機械で付ける（R3）
**Files:**
- Create: `scripts/sim/provenance.ts`
- Modify: `scripts/sim/summary.ts`、`scripts/sim/prompts/supervisor.md`
- Test: `tests/unit/sim/provenance.test.ts`、`tests/unit/sim/summary.test.ts`

r2 の要点: skimmer は読んでいない節の中身を考察に書いた（F3）。監督の前に、提出のコードの語と考察の用語が、その時点までの sim の出力に出ていたかを機械で調べ、出ていないものに印を付けます（現実味の直し 3）。

**Interfaces:**
- Consumes: `CommandRecord`（`ts`、`output`、Task 4 の `injected[].to`）、`SubmissionRecord`。
- Produces:
  - `export function wordsOf(text: string, o: { katakana: boolean }): string[]` — 重ならない小文字の語。英字の語は `/[A-Za-z_][A-Za-z0-9_-]*/g`、`katakana` なら `/[ァ-ヶー]{2,}/g` も。
  - `export interface ProvenanceMark { assignmentId: string; attempt: number; code: string[]; reflection: string[] }`
  - `export function provenanceMarks(submissions: SubmissionRecord[], commands: CommandRecord[]): ProvenanceMark[]` — 提出ごとに、`ts` がその提出より前の命令の `output` と `injected[].to` の語を「出ていた語」とし、`code` = `wordsOf(html + css + js, { katakana: false })`、`reflection` = `wordsOf(reflection, { katakana: true })` のうち出ていない語。どちらも空の提出は返さない。
  - `PersonaStats.provenance: ProvenanceMark[]`

- [ ] **Step 1: 失敗するテストを書く**（`provenance.test.ts`）
```ts
it("それまでの出力に無かったコードの語に印を付ける（大文字小文字は区別しない）", () => {
  const marks = provenanceMarks([sub("t2", { html: "<H1>a</H1><section>b</section>" })], [cmd("t1", "見出しは <h1> で書きます")]);
  expect(marks).toEqual([{ assignmentId: "x", attempt: 1, code: ["section"], reflection: [] }]);
});
it("提出よりあとの出力は数えない", () => {});
it("考察の英字の語とカタカナの語に印を付ける", () => { /* "パディングで padding を…"、出力に padding だけ → reflection: ["パディング"] */ });
it("道具が入れたまちがいの語（injected の to）は、出ていたものとして扱う", () => { /* <hl> */ });
```
`summary.test.ts`: 印のある提出が、表に `- 出どころの印（それまでの sim の出力に無かった語）: 1 提出` と `  - x #1: コード section` の形で出る。印が無ければ `0 提出` だけ。

- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim/provenance.test.ts tests/unit/sim/summary.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装する**。`supervisor.md` の「現実味」に「`summary.md` の出どころの印を、1つずつ見る。学習者の自分の情報（名前・好きなもの）や、課題が求める自分の言葉なら問題なし。教材の外の知識なら基準2の候補にする」を足す。
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/sim` / Expected: PASS
- [ ] **Step 5: コミット**
```bash
git add scripts/sim/provenance.ts scripts/sim/summary.ts scripts/sim/prompts/supervisor.md tests/unit/sim/provenance.test.ts tests/unit/sim/summary.test.ts
git commit -m "feat(sim): 提出の語が、それまでの sim の出力に出ていたかを調べて印を付ける"
```

### Task 7: 基準に肯定の短い label を足す（F6）
**Files:**
- Modify: `src/lib/content/schema.ts`、`src/lib/grading/grade.ts`、`src/lib/submissions/history.ts`（`toJudgment`）、`src/lib/screen-text.ts`、`src/app/assignments/[id]/result-view.tsx`、`scripts/sim/assignment-text.ts`（`formatResult`）、`content/assignments/*.yaml`（1週目の8つ）
- Test: `tests/unit/screen-text.test.tsx`、`tests/unit/result-view.test.tsx`（新規）、`tests/unit/submissions/history.test.ts`、`tests/unit/content/schema.test.ts`、`tests/unit/content/labels.test.ts`（新規）、`tests/unit/sim/assignment.test.ts`

r2 の要点: 「✓ できています　見出し（h1）が書かれていない」のように、ok の行に否定の条件文が出る。本物の `result-view.tsx` の JudgmentRow も同じで、初心者が読み違える恐れがある。

**Interfaces:**
- Produces: `Criterion.label?: string`（YAML は `label:`、省略可）。`Judgment.label?: string`（基準に label があるときだけ入れる）。`src/lib/screen-text.ts` に `export function judgmentText(j: { status: CheckStatus; condition: string; label?: string }): string` — `violated` なら `condition`、それ以外は `label ?? condition`。

- [ ] **Step 1: 先に読む**: `node_modules/next/dist/docs/app/getting-started/server-and-client-components.md`（`result-view.tsx` は client の `submission-area.tsx` から使われる）。
- [ ] **Step 2: 失敗するテストを書く**
```ts
// screen-text.test.tsx
expect(judgmentText({ status: "ok", condition: "見出し（h1）が書かれていない", label: "見出し（h1）が書かれている" })).toBe("見出し（h1）が書かれている");
expect(judgmentText({ status: "pending", condition: "c", label: "l" })).toBe("l");
expect(judgmentText({ status: "violated", condition: "c", label: "l" })).toBe("c");
expect(judgmentText({ status: "ok", condition: "c" })).toBe("c");
```
  - `result-view.test.tsx`（`renderToStaticMarkup(<ResultView result={…} />)`）: ok の行は label を出し condition を出さない。violated の行は condition と explain を出す。「label の無い古い判定は condition を出す」。
  - `history.test.ts`: jsonb の要素に `label` があれば残る。無ければ `label` のキーは無い。
  - `schema.test.ts`: `label` の無い基準も、`label: "…"` の基準も通る。`label: ""` は通らない。
  - `labels.test.ts`: `loadAllAssignments` で読んだ課題のうち `day <= 5` のものは、すべての基準に label があり、`label !== condition`、label が `/(ない|ません)$/` で終わらない（計画6の6日目からの課題には効かない）。
  - `assignment.test.ts`: `formatResult` の ok の行が label を出す。
- [ ] **Step 3: 失敗を確かめる** — Run: `npx vitest run tests/unit/screen-text.test.tsx tests/unit/result-view.test.tsx tests/unit/submissions/history.test.ts tests/unit/content tests/unit/sim/assignment.test.ts` / Expected: FAIL
- [ ] **Step 4: 実装する**。`JudgmentRow` の3つの場合と `formatResult` が `judgmentText(j)` を使う。8つの YAML のすべての基準に、condition の肯定の形の label を足す（例: 「名前の見出し（h1）が書かれていない」→「名前の見出し（h1）が書かれている」、「考察が、課題の内容と合っていない」→「考察が、課題の内容と合っている」、「タグの中に全角スペースがある」→「タグの中に全角スペースがない」は否定で終わるので「タグの中の空白が、半角になっている」）。condition・explain・check は変えない。
- [ ] **Step 5: 通ることを確かめる** — Run: `npm test && npm run typecheck && npm run lint && npm run content:check && npm run mistakes:stats -- --strict && npm run mistakes:verify` / Expected: すべて PASS
- [ ] **Step 6: コミット**
```bash
git add src content/assignments tests/unit scripts/sim/assignment-text.ts
git commit -m "feat: 採点結果の ok・保留の行は、肯定の短い label を出す"
```

### Task 8: 書く場所を複数にする（F7）
**Files:**
- Modify: `src/lib/content/schema.ts`、`src/lib/course.ts`、`src/app/assignments/[id]/page.tsx`、`scripts/sim/assignment-text.ts`、`content/assignments/mini-01-profile.yaml`、`content/mistakes/mini-01-profile.yaml`
- Test: `tests/unit/content/schema.test.ts`、`tests/unit/course.test.ts`、`tests/unit/sim/assignment.test.ts`

r2 の要点: mini-01 の「書く場所」の欄がまだ HTML だけ（`writeIn` が1つ）。学習者は自力で抜けたが、画面と sim の両方で直す。

**Interfaces:**
- Consumes: Task 7 の schema（同じファイル）。
- Produces:
  - YAML の `write_in` は `html` のような1つ、または `[html, css]` のような重ならない1つ以上の列。
  - `Assignment.writeIn: FileKind`（列の最初。最初に開くタブ。型は今のまま）、`Assignment.writeTabs?: FileKind[]`（schema は常に入れる。テスト用の手書きの値には無くてよい）。
  - `src/lib/course.ts`: `export function writeTabsOf(a: { writeIn: FileKind; writeTabs?: FileKind[] }): FileKind[]`、`writeInLabel(k: FileKind | readonly FileKind[]): string` — 1つなら今の文（`HTML タブ（HTML）`）、2つなら `HTML タブと CSS タブ`、3つなら `HTML タブ、CSS タブと JS タブ`。

- [ ] **Step 1: 失敗するテストを書く**
```ts
// schema.test.ts
expect(parse({ ...base, write_in: "css" })).toMatchObject({ writeIn: "css", writeTabs: ["css"] });
expect(parse({ ...base, write_in: ["html", "css"] })).toMatchObject({ writeIn: "html", writeTabs: ["html", "css"] });
expect(fails({ ...base, write_in: [] })).toBe(true);
expect(fails({ ...base, write_in: ["html", "html"] })).toBe(true);
// course.test.ts
expect(writeInLabel("html")).toBe("HTML タブ（HTML）");
expect(writeInLabel(["html", "css"])).toBe("HTML タブと CSS タブ");
expect(writeInLabel(["html", "css", "js"])).toBe("HTML タブ、CSS タブと JS タブ");
expect(writeTabsOf({ writeIn: "js" })).toEqual(["js"]);
```
`assignment.test.ts`: `writeTabs: ["html", "css"]` の課題で `書く場所: HTML タブと CSS タブ　→ フォルダ <id> の中の html と css に書きます`。`writeTabs` の無い課題は今の行のまま。
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/content/schema.test.ts tests/unit/course.test.ts tests/unit/sim/assignment.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装する**。`page.tsx` は `writeInLabel(writeTabsOf(assignment))`、`initialTab={assignment.writeIn}` は今のまま（先に `node_modules/next/dist/docs/app/getting-started/layouts-and-pages.md` を読む）。mini-01 を `write_in: [html, css]` にする（本文の1行目「この課題は、HTML タブと CSS タブの両方に書きます。」は残す）。
- [ ] **Step 4: 保存庫に1件足す**: mini-01 に、`</h1>` の `/` が抜けた提出（`<h1>はると<h1>` のあとに `<p>` と `<ul>`、CSS は正しい）を `typo-h1-close-missing-slash` として足す。`type` と `hits` は Chromium での見え方（`npm run sim:render`）で決め、採点の結果を写さない。
- [ ] **Step 5: 通ることを確かめる** — Run: `npm test && npm run typecheck && npm run lint && npm run content:check && npm run mistakes:stats -- --strict && npm run mistakes:verify && npx playwright test tests/browser/solutions.spec.ts --trace off` / Expected: すべて PASS
- [ ] **Step 6: コミット**
```bash
git add src content tests
git commit -m "feat: 書く場所を複数のタブにできるようにし、ミニ制作は HTML タブと CSS タブにする"
```

### Task 9: `sim:learner` の `--model`（R5）
**Files:**
- Modify: `scripts/sim/learner/claude-args.ts`、`scripts/sim/learner/transcript.ts`（`checkInit`）、`scripts/sim/learner/run-learner.ts`（`parseArgs`、`SessionInfo`、`launch`、`USAGE`）
- Test: `tests/unit/sim/learner.test.ts`

r2 の要点: 現実味の直し 6（Haiku との A/B）のための道具だけを入れます。A/B を回すことは、この計画に入れません。

**Interfaces:**
- Consumes: Task 1 の `LearnerStatus`。
- Produces: `export const LEARNER_MODELS = ["sonnet", "haiku"] as const; export type LearnerModel`。`buildClaudeArgs(o: { sessionId; resume; systemPrompt; model: LearnerModel })`。`checkInit(event, repo = REPO_ROOT, model: LearnerModel = "sonnet")` は `event.model` に `model` が含まれるかを見る（文: `モデルが ${model} ではありません: …`）。`SessionInfo.model: LearnerModel`。`start` だけが `--model <sonnet|haiku>` を受け、既定は `sonnet`。`resume`・`continue` は `session.model ?? "sonnet"` を使う。

- [ ] **Step 1: 失敗するテストを書く**
```ts
expect(buildClaudeArgs({ ...o, model: "haiku" })).toEqual(expect.arrayContaining(["--model", "haiku"]));
expect((parseArgs(["start", "--run", "r3", "--persona", "ime"]) as Options).model).toBe("sonnet");
expect((parseArgs(["start", "--run", "r3", "--persona", "ime", "--model", "haiku"]) as Options).model).toBe("haiku");
expect(typeof parseArgs(["start", "--run", "r3", "--persona", "ime", "--model", "gpt"])).toBe("string");
expect(checkInit({ ...okInit, model: "claude-haiku-5-5" }, repo, "haiku")).toEqual([]);
expect(checkInit({ ...okInit, model: "claude-haiku-5-5" }, repo)).toContainEqual(expect.stringContaining("sonnet"));
```
今の「sonnet・stream-json・verbose・-p」は `model: "sonnet"` を渡して PASS のまま。
- [ ] **Step 2: 失敗を確かめる** — Run: `npx vitest run tests/unit/sim/learner.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装する**（`Options` に `model: LearnerModel`。`resume`・`continue` に `--model` を付けたら USAGE を返す。最後の1行に `（モデル <model>）` を足す）
- [ ] **Step 4: 通ることを確かめる** — Run: `npx vitest run tests/unit/sim && npm run typecheck` / Expected: PASS
- [ ] **Step 5: コミット**
```bash
git add scripts/sim/learner tests/unit/sim/learner.test.ts
git commit -m "feat(sim): sim:learner に --model を足す（既定は sonnet）"
```

---

## そのあと（main のセッションが行う）
- 3周目（r3）を3人で day0 から回し、監督の洗い出しを行い、Yuki に短く報告します。基準1は `valid` が true のペルソナだけで判定します。
- 現実味の物差しは、時間ではなく、提出回数・断られた回数（`refused`、`deniedAttempts`）・notes・出どころの印で見ます。
- Haiku との A/B（`--model haiku`）を回すかは、r3 の結果を見て決めます。
