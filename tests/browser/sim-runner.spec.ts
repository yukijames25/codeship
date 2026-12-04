import { expect, test } from "@playwright/test";
import fs from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runForSim, withSimBrowser } from "../../scripts/sim/browser";
import { loadSimContent } from "../../scripts/sim/content";
import { IME_PERSONA, injectImeMistakes, injectSlip, mistakeSeed, undoInjections } from "../../scripts/sim/inject";
import type { OperationFacts } from "../../scripts/sim/operate";
import { RESULT_PANE, screenshotRun } from "../../scripts/sim/render";
import { loadAllAssignments } from "../../src/lib/content/load";
import { gradeSubmission } from "../../src/lib/grading/grade";
import { LOOP_LIMIT_ERROR } from "../../src/lib/runner/srcdoc";
import { setupRunnerPage } from "../helpers/browser-runner";
import { readSolution } from "../helpers/solutions";

const MODEL_HTML = `<input id="item">
<input id="price" type="number">
<button type="button" id="add">追加</button>
<ul id="list"></ul>
<p id="total"></p>
<button type="button" id="clear">全部消す</button>`;

const MODEL_JS = `let expenses = [];
const saved = localStorage.getItem("expenses");
if (saved !== null) {
  expenses = JSON.parse(saved);
}

function render() {
  const list = document.getElementById("list");
  list.innerHTML = "";
  let total = 0;
  for (let i = 0; i < expenses.length; i++) {
    const li = document.createElement("li");
    li.textContent = expenses[i].item + "に" + expenses[i].price + "円";
    list.appendChild(li);
    total = total + expenses[i].price;
  }
  document.getElementById("total").textContent = "合計" + total + "円";
}

function save() {
  localStorage.setItem("expenses", JSON.stringify(expenses));
}

document.getElementById("add").addEventListener("click", function () {
  const item = document.getElementById("item").value;
  const price = Number(document.getElementById("price").value);
  expenses.push({ item: item, price: price });
  save();
  render();
});

document.getElementById("clear").addEventListener("click", function () {
  expenses = [];
  save();
  render();
});

render();
`;

const files = (p: Partial<{ html: string; css: string; js: string }>) => ({ html: "", css: "", js: "", ...p });

test.beforeEach(async ({ page }) => {
  await setupRunnerPage(page);
});

test("console.log の出力が logs に入る", async ({ page }) => {
  const r = await runForSim(page, files({ js: "console.log(1+1)" }), null);
  expect(r.logs).toEqual(["2"]);
});

test("無限ループはループ上限で止まり、時間切れにはならない", async ({ page }) => {
  test.setTimeout(20_000);
  const r = await runForSim(page, files({ js: "while(true){}" }), null);
  expect(r.errors).toContain(LOOP_LIMIT_ERROR);
  expect(r.timedOut).toBe(false);
});

test("HTML の文字が bodyText に入る", async ({ page }) => {
  const r = await runForSim(page, files({ html: "<h1>見出し</h1>" }), null);
  expect(r.bodyText).toContain("見出し");
});

test("課題つきなら本番の提出と同じ probes で dom も集める。課題なしなら集めない", async ({ page }) => {
  const content = loadSimContent(fileURLToPath(new URL("../unit/sim/fixtures", import.meta.url)));
  const assignment = content.assignments.find((a) => a.id === "fx-01-heading")!;
  const withDom = await runForSim(page, files({ html: "<h1>a</h1>" }), assignment);
  expect(withDom.dom).toBeDefined();
  const withoutDom = await runForSim(page, files({ html: "<h1>a</h1>" }), null);
  expect(withoutDom.dom).toBeUndefined();
});

test("sim:render は、実行結果の欄と同じ大きさで iframe 全体を撮る", async ({ page }, testInfo) => {
  const out = testInfo.outputPath("render.png");
  const r = await screenshotRun(page, files({ html: "<h1>見出し</h1>", css: "body{height:2000px}" }), null, out);
  expect(r.bodyText).toContain("見出し");
  const png = fs.readFileSync(out);
  // PNG の IHDR: 16 バイト目から幅、20 バイト目から高さ
  expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual(RESULT_PANE);
});

test("withSimBrowser の run は、screenshot があれば実行結果の欄と同じ大きさの画像を書く", async ({}, testInfo) => {
  const out = testInfo.outputPath("screen.png");
  await withSimBrowser((run) => run({ html: "<h1>a</h1>", css: "", js: "" }, null, { screenshot: out }));
  const png = fs.readFileSync(out);
  expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual({ width: 584, height: 248 });
});

test("名札・数の入力欄・ボタンを、使い捨ての iframe で試す。採点の結果と画像は変わらない", async ({}, testInfo) => {
  const out = testInfo.outputPath("screen.png");
  const f = {
    html: '<label for="p">金額</label><input type="number" id="p"><label>品名</label><input id="i"><button id="b">追加</button>',
    css: "",
    js: 'document.getElementById("b").addEventListener("click", () => { console.log("押した"); });',
  };
  let facts: OperationFacts | null = null;
  const r = await withSimBrowser((run) =>
    run(f, null, {
      screenshot: out,
      onOperations: (x) => {
        facts = x;
      },
    }),
  );
  expect(r.logs).toEqual([]);
  expect(facts!.labels).toEqual([
    { text: "金額", control: '入力欄（id="p"）' },
    { text: "品名", control: null },
  ]);
  expect(facts!.unlabeled).toEqual(['入力欄（id="i"）']);
  expect(facts!.numbers).toEqual([{ name: '入力欄（id="p"）', value: "" }]);
  expect(facts!.buttons).toEqual([{ text: "追加", pressed: true, logs: ["押した"], errors: [], pageChanged: false }]);
  // 試しは画像を撮りなおさない: 採点の結果と同じ大きさの画像が1枚だけ
  const png = fs.readFileSync(out);
  expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual(RESULT_PANE);
});

test("全角スペースで名札が切れた入力欄を、名札が無いと言う（r8 skimmer html-03 #1）", async () => {
  let facts: OperationFacts | null = null;
  await withSimBrowser((run) =>
    run(
      {
        html: '<h1>出費メモ</h1>\n<p>\n  <label for="item">品名</label>\n  <input type="text" id="item">\n</p>\n<p>\n  <label\u3000for="price">金額</label>\n  <input type="number" id="price">\n</p>\n<button type="button" id="add">追加</button>',
        css: "",
        js: "",
      },
      null,
      { onOperations: (x) => { facts = x; } },
    ),
  );
  expect(facts!.labels).toEqual([{ text: "品名", control: '入力欄（id="item"）' }]);
  expect(facts!.unlabeled).toEqual(['入力欄（id="price"）']);
});

test("名札で囲んだ欄・ボタンの種類・隠れた欄は名札が無いと言わない。textarea と select は言う。5つまで", async () => {
  let facts: OperationFacts | null = null;
  await withSimBrowser((run) =>
    run(
      {
        html: '<label>名<input id="a"></label><input type="hidden" id="h"><input type="submit" id="s"><input type="button" id="b"><textarea id="t"></textarea><select id="se"></select><input id="u1"><input id="u2"><input id="u3"><input id="u4">',
        css: "",
        js: "",
      },
      null,
      { onOperations: (x) => { facts = x; } },
    ),
  );
  expect(facts!.unlabeled).toEqual([
    '入力欄（id="t"）',
    '入力欄（id="se"）',
    '入力欄（id="u1"）',
    '入力欄（id="u2"）',
    '入力欄（id="u3"）',
  ]);
});

test("押すと止まらないループのボタン、押すと自分を消すボタン、隠れたボタンでも終わる", async () => {
  test.setTimeout(30_000);
  const started = Date.now();
  let facts: OperationFacts | null = null;
  const r = await withSimBrowser((run) =>
    run(
      {
        html: '<button id="loop">ループ</button><button id="gone">消える</button><button id="hid" style="display:none">隠れた</button>',
        css: "",
        js: 'document.getElementById("loop").addEventListener("click", () => { while (true) {} });\ndocument.getElementById("gone").addEventListener("click", function () { this.remove(); });',
      },
      null,
      {
        onOperations: (x) => {
          facts = x;
        },
      },
    ),
  );
  expect(Date.now() - started).toBeLessThan(20_000);
  expect(r.errors).toEqual([]);
  const [loop, gone, hidden] = facts!.buttons;
  expect(loop.pressed).toBe(true);
  expect(loop.errors.some((e) => e.includes(LOOP_LIMIT_ERROR))).toBe(true);
  expect(gone.text).toBe("消える");
  expect(gone.pressed).toBe(true);
  expect(gone.pageChanged).toBe(true);
  expect(hidden).toMatchObject({ text: "隠れた", pressed: false });
});

test("ime のまちがいを模範解答に入れて動かすと、満点でない課題が1つ以上ある", async ({ page }) => {
  test.setTimeout(60_000);
  const results: { id: string; score: number; points: number; injected: number }[] = [];
  for (const a of loadAllAssignments()) {
    const fx = readSolution(a.id);
    if (!fx) continue;
    const { files, injected } = injectImeMistakes(
      fx,
      mistakeSeed(IME_PERSONA, a.id, 1),
      { injected: [], fixed: [] },
      { html: a.starter.html, css: a.starter.css, js: a.starter.js },
    );
    const run = await runForSim(page, files, a, { steps: true });
    const { score } = gradeSubmission(a, { ...files, reflection: fx.reflection, run });
    results.push({ id: a.id, score, points: a.points, injected: injected.length });
  }
  expect(results.filter((r) => r.score < r.points).length, JSON.stringify(results)).toBeGreaterThan(0);
});

test("うっかりを模範解答に literal の種で入れて動かすと、満点でない課題が1つ以上ある", async ({ page }) => {
  test.setTimeout(60_000);
  const results: { id: string; score: number; points: number; key: string | null }[] = [];
  for (const a of loadAllAssignments()) {
    const fx = readSolution(a.id);
    if (!fx) continue;
    const r = injectSlip(
      { html: fx.html, css: fx.css, js: fx.js },
      mistakeSeed("literal", a.id, 1),
      null,
      { html: a.starter.html, css: a.starter.css, js: a.starter.js },
    );
    const run = await runForSim(page, r.files, a, { steps: true });
    const { score } = gradeSubmission(a, { ...r.files, reflection: fx.reflection, run });
    results.push({ id: a.id, score, points: a.points, key: r.injected?.key ?? null });
  }
  expect(results.filter((r) => r.score < r.points).length, JSON.stringify(results)).toBeGreaterThan(0);
});

test("js のうっかり: js-01-loop の模範解答に js-off-by-one を入れると満点でなく、直すと満点。js-drop-paren ではエラーの文が出る", async ({ page }) => {
  test.setTimeout(60_000);
  const a = loadAllAssignments().find((x) => x.id === "js-01-loop")!;
  const fx = readSolution(a.id)!;
  const model = { html: fx.html, css: fx.css, js: fx.js };
  const starter = { html: a.starter.html, css: a.starter.css, js: a.starter.js };
  const score = async (js: string) => {
    const files = { ...model, js };
    const run = await runForSim(page, files, a, { steps: true });
    return { run, score: gradeSubmission(a, { ...files, reflection: fx.reflection, run }).score };
  };
  const slip = (kind: string) => {
    for (let n = 1; n <= 200; n++) {
      const r = injectSlip(model, mistakeSeed("literal", a.id, n), null, starter);
      if (r.injected?.key === `js:${kind}#0`) return r;
    }
    throw new Error(`${kind} が選ばれる種がありません`);
  };

  const off = slip("js-off-by-one");
  expect(off.files.js).toContain("i < 10");
  const slipped = await score(off.files.js);
  expect(slipped.run.logs).toHaveLength(9); // 出力が1行足りない
  expect(slipped.score).toBeLessThan(a.points);
  expect((await score(undoInjections(off.files.js, "js", [off.injected!]))).score).toBe(a.points);

  const paren = slip("js-drop-paren");
  const broken = await score(paren.files.js);
  expect(broken.run.errors.length).toBeGreaterThan(0);
  expect(broken.run.errors.join("\n")).toMatch(/SyntaxError|Unexpected|構文|文法/);
  expect(broken.score).toBeLessThan(a.points);
  expect((await score(undoInjections(paren.files.js, "js", [paren.injected!]))).score).toBe(a.points);
});

test("台本のある課題では、提出（steps: true）のときだけ台本どおりに動かす。実行のときは動かさない", async ({ page }) => {
  const dir = join(process.cwd(), "tests", "fixtures", "assignments");
  const assignment = loadAllAssignments(dir).find((a) => a.id === "test-steps-storage")!;
  const model = { html: MODEL_HTML, css: "li { color: #333; }", js: MODEL_JS };
  const submitted = await runForSim(page, model, assignment, { steps: true });
  expect(submitted.bodyText).toContain("おにぎりに80円");
  // 課題画面の「実行」ボタンと同じ: 台本は動かさないが、課題の probes で dom は集める
  const ran = await runForSim(page, model, assignment);
  expect(ran.bodyText).not.toContain("おにぎりに80円");
  expect(ran.dom).toBeDefined();
  const without = await runForSim(page, model, null, { steps: true });
  expect(without.bodyText).not.toContain("おにぎりに80円");
});

test("withSimBrowser の run は、steps: true のときだけ台本どおりに動かす（screenshot つきの実行では動かさない）", async ({}, testInfo) => {
  const dir = join(process.cwd(), "tests", "fixtures", "assignments");
  const assignment = loadAllAssignments(dir).find((a) => a.id === "test-steps-storage")!;
  const model = { html: MODEL_HTML, css: "li { color: #333; }", js: MODEL_JS };
  const out = testInfo.outputPath("screen.png");
  const r = await withSimBrowser(async (run) => ({
    ran: await run(model, assignment, { screenshot: out }),
    submitted: await run(model, assignment, { steps: true }),
  }));
  expect(r.ran.bodyText).not.toContain("おにぎりに80円");
  expect(r.submitted.bodyText).toContain("おにぎりに80円");
});
