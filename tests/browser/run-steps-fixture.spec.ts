import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { loadAllAssignments } from "../../src/lib/content/load";
import { gradeSubmission } from "../../src/lib/grading/grade";
import { probesFor } from "../../src/lib/grading/probes";
import type { RunResult } from "../../src/lib/runner/srcdoc";
import { runFiles, setupRunnerPage } from "../helpers/browser-runner";

// 台本（run_steps）と localStorage の代わりを、テスト専用の課題で通しで確かめる。
const FIXTURE_DIR = join(process.cwd(), "tests", "fixtures", "assignments");
const assignment = loadAllAssignments(FIXTURE_DIR).find((a) => a.id === "test-steps-storage")!;

type Files = { html: string; css: string; js: string };

/** from を1回だけ to に置き換える。from が無ければテストの書き間違いなので投げる */
function swap(s: string, from: string, to: string): string {
  if (!s.includes(from)) throw new Error(`置き換えるところがありません: ${from}`);
  return s.replace(from, to);
}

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

const model: Files = { html: MODEL_HTML, css: "li { color: #333; }", js: MODEL_JS };

const FORM_HTML = `<form id="form">
<input id="item">
<input id="price" type="number">
<button id="add">追加</button>
</form>
<ul id="list"></ul>
<p id="total"></p>
<button type="button" id="clear">全部消す</button>`;

const cases: { name: string; files: Files; violated: string[]; bodyIncludes?: string; lastError?: string }[] = [
  { name: "模範", files: model, violated: [] },
  {
    name: "stringify 忘れ",
    files: { ...model, js: swap(MODEL_JS, "JSON.stringify(expenses)", "expenses") },
    violated: ["restores", "clear-and-total"],
  },
  {
    name: "画面だけ消す",
    files: {
      ...model,
      js: swap(
        MODEL_JS,
        "  expenses = [];\n  save();\n  render();",
        '  document.getElementById("list").innerHTML = "";\n  document.getElementById("total").textContent = "合計0円";',
      ),
    },
    violated: ["clear-and-total"],
    bodyIncludes: "合計430円",
  },
  {
    name: "Number 忘れ",
    files: {
      ...model,
      js: swap(MODEL_JS, 'Number(document.getElementById("price").value)', 'document.getElementById("price").value'),
    },
    violated: ["clear-and-total"],
  },
  {
    name: "id のまちがい",
    files: { ...model, html: swap(MODEL_HTML, 'id="add"', 'id="ad"') },
    violated: ["has-add", "restores", "clear-and-total"],
    lastError: "自動の操作: `#add` が見つかりませんでした",
  },
  {
    name: "<form> と submit",
    files: {
      ...model,
      html: FORM_HTML,
      js: swap(
        MODEL_JS,
        'document.getElementById("add").addEventListener("click", function () {',
        'document.getElementById("form").addEventListener("submit", function (e) {\n  e.preventDefault();',
      ),
    },
    violated: ["restores", "clear-and-total"],
  },
  {
    name: "sessionStorage",
    files: { ...model, js: MODEL_JS.replaceAll("localStorage", "sessionStorage") },
    violated: ["restores", "clear-and-total"],
  },
];

async function grade(page: Page, files: Files): Promise<{ run: RunResult; violated: string[]; score: number }> {
  const run = await runFiles(page, files, probesFor(assignment), assignment.runSteps ?? null);
  const result = gradeSubmission(assignment, { ...files, reflection: "", run });
  const violated = result.judgments.filter((j) => j.status === "violated").map((j) => j.criterionId).sort();
  return { run, violated, score: result.score };
}

test("テスト専用の課題に台本がある", () => {
  expect(assignment.runSteps?.length).toBe(12);
});

for (const c of cases) {
  test(`${c.name}: 違反する基準は ${c.violated.join("・") || "なし"}`, async ({ page }) => {
    await setupRunnerPage(page);
    const { run, violated, score } = await grade(page, c.files);
    const detail = JSON.stringify({ logs: run.logs, errors: run.errors, bodyText: run.bodyText });
    expect(run.timedOut, detail).toBe(false);
    expect(violated, detail).toEqual([...c.violated].sort());
    if (c.violated.length === 0) expect(score).toBe(10);
    if (c.bodyIncludes) expect(run.bodyText).toContain(c.bodyIncludes);
    if (c.lastError) expect(run.errors.at(-1)).toBe(c.lastError);
  });
}

test("同じ提出は、何回動かしても同じ結果", async ({ page }) => {
  await setupRunnerPage(page);
  const a = await runFiles(page, model, probesFor(assignment), assignment.runSteps ?? null);
  const b = await runFiles(page, model, probesFor(assignment), assignment.runSteps ?? null);
  expect(a.timedOut).toBe(false);
  expect(b).toEqual(a);
});

test("親のページの本物の localStorage に何も残らない", async ({ page }) => {
  test.setTimeout(60_000);
  await setupRunnerPage(page);
  for (const c of cases) await runFiles(page, c.files, probesFor(assignment), assignment.runSteps ?? null);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test("すべての課題の run_steps のセレクタを document.querySelector が読める", async ({ page }) => {
  await setupRunnerPage(page);
  const selectors = [...loadAllAssignments(), assignment]
    .flatMap((a) => a.runSteps ?? [])
    .flatMap((s) => (s.kind === "fill" || s.kind === "click" ? [s.selector] : []));
  expect(selectors.length).toBeGreaterThan(0);
  const bad = await page.evaluate((list) => {
    const out: string[] = [];
    for (const sel of list) {
      try {
        document.querySelector(sel);
      } catch {
        out.push(sel);
      }
    }
    return out;
  }, selectors);
  expect(bad).toEqual([]);
});
