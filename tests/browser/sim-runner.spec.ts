import { expect, test } from "@playwright/test";
import fs from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runForSim, withSimBrowser } from "../../scripts/sim/browser";
import { loadSimContent } from "../../scripts/sim/content";
import { IME_PERSONA, injectImeMistakes, injectSlip, mistakeSeed } from "../../scripts/sim/inject";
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
