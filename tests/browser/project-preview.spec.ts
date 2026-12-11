import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ProjectFiles } from "../../src/lib/project/files";
import { buildPreviewHtml } from "../../src/lib/project/preview";
import { buildSrcdoc, LOOP_LIMIT_ERROR, RUN_LOG_MESSAGE, RUN_RESULT_MESSAGE } from "../../src/lib/runner/srcdoc";

// crypto.subtle と crypto.randomUUID は安全なコンテキストでだけ使えるので、親は https にする（中身は route で返す）
const ORIGIN = "https://codeship.test";
const DONE = "__DONE__";

const template = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../templates/shift-privacy/${name}`, import.meta.url)), "utf8");

async function openParent(page: Page) {
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><html><head><title>parent</title></head><body><div id=box></div></body></html>",
    }),
  );
  await page.goto(`${ORIGIN}/projects/1/edit`);
}

/**
 * buildPreviewHtml → buildSrcdoc（runInIframe と同じ組み立て）を sandbox="allow-scripts" の iframe の srcdoc に入れ、
 * 最初の結果と、そのあとに増えた console 出力を、DONE の行が出るか timeoutMs まで集める。
 */
async function runProject(page: Page, files: ProjectFiles, timeoutMs = 8_000) {
  const preview = buildPreviewHtml(files);
  const runId = "preview-run";
  const srcdoc = buildSrcdoc({ html: preview.html, css: "", js: "" }, runId);
  const out = await page.evaluate(
    ({ srcdoc, runId, types, done, timeoutMs }) =>
      new Promise<{ logs: string[]; errors: string[]; sandbox: string | null }>((resolve) => {
        const logs: string[] = [];
        const errors: string[] = [];
        const iframe = document.createElement("iframe");
        iframe.setAttribute("sandbox", "allow-scripts");
        iframe.srcdoc = srcdoc;
        const sandbox = iframe.getAttribute("sandbox");
        const finish = () => {
          window.removeEventListener("message", onMessage);
          clearTimeout(timer);
          iframe.remove();
          resolve({ logs, errors, sandbox });
        };
        const onMessage = (e: MessageEvent) => {
          if (e.source !== iframe.contentWindow) return;
          const d = e.data;
          if (!d || d.runId !== runId || !types.includes(d.type)) return;
          logs.push(...d.logs);
          errors.push(...d.errors);
          if (logs.includes(done)) finish();
        };
        const timer = setTimeout(finish, timeoutMs);
        window.addEventListener("message", onMessage);
        document.getElementById("box")!.appendChild(iframe);
      }),
    { srcdoc, runId, types: [RUN_RESULT_MESSAGE, RUN_LOG_MESSAGE], done: DONE, timeoutMs },
  );
  return { ...out, missing: preview.missing };
}

test.beforeEach(async ({ page }) => {
  await openParent(page);
});

test("shift-privacy の crypto.js と store.js を import するモジュールが動く", async ({ page }) => {
  const r = await runProject(page, {
    "index.html": [
      "<!doctype html><html><head>",
      '<link rel="stylesheet" href="style.css">',
      '<script type="module" src="app.js"></script>',
      '</head><body><p id="status">まだ</p></body></html>',
    ].join("\n"),
    "style.css": "#status { color: rgb(1, 2, 3); }",
    "lib/crypto.js": template("crypto.js"),
    "lib/store.js": template("store.js"),
    "lib/memory-backend.js": template("memory-backend.js"),
    "lib/local-backend.js": template("local-backend.js"),
    "lib/rules.js": template("rules.js"),
    "app.js": `
import { setupWorkspace, addStaff, listStaffNames, unlock } from "./lib/store.js";
import { createMemoryBackend } from "./lib/memory-backend.js";
import { DecryptError, VERIFIER_TEXT } from "./lib/crypto.js";

try {
  const backend = createMemoryBackend();
  // 学習者のコードでは回数を渡さない（ここはテストなので速くする）
  const key = await setupWorkspace(backend, "ひみつの合言葉", 1000);
  await addStaff(backend, key, "山田 花子");
  const names = await listStaffNames(backend, key);
  console.log("names:" + names.map((n) => n.name).join(","));
  const again = await unlock(backend, "ひみつの合言葉");
  console.log("unlock:" + ((await listStaffNames(backend, again))[0].name));
  // store.js が import した crypto.js と、ここで import した crypto.js は同じモジュール
  console.log("same-module:" + (new DecryptError() instanceof Error) + ":" + VERIFIER_TEXT);
  const status = document.getElementById("status");
  status.textContent = "OK";
  console.log("color:" + getComputedStyle(status).color);
} catch (e) {
  console.error("app failed: " + e);
}
console.log(${JSON.stringify(DONE)});
`,
  });
  expect(r.sandbox).toBe("allow-scripts");
  expect(r.missing).toEqual([]);
  expect(r.errors).toEqual([]);
  expect(r.logs).toContain("names:山田 花子");
  expect(r.logs).toContain("unlock:山田 花子");
  expect(r.logs).toContain("same-module:true:codeship-shift-ok");
  expect(r.logs).toContain("color:rgb(1, 2, 3)");
});

test("モジュールを2か所から import しても、1回だけ評価される", async ({ page }) => {
  const r = await runProject(page, {
    "index.html":
      '<script type="module" src="a.js"></script><script type="module">import { count } from "./lib/counter.js"; import "./a.js"; console.log("count:" + count()); console.log("__DONE__");</script>',
    "a.js": 'import { count } from "./lib/counter.js"; count();',
    "lib/counter.js": "let n = 0; export function count() { return ++n; }",
  });
  expect(r.errors).toEqual([]);
  expect(r.logs).toContain("count:2");
});

test("classic の script と defer の script", async ({ page }) => {
  const r = await runProject(page, {
    "index.html":
      '<head><script src="js/early.js"></script><script src="js/late.js" defer></script></head><body><p id="x">x</p><script src="js/inline.js"></script></body>',
    "js/early.js": 'var early = "early"; console.log("early:" + (document.getElementById("x") === null));',
    "js/inline.js": 'console.log("inline:" + early + ":" + document.getElementById("x").textContent + ":" + "</script>");',
    "js/late.js": 'console.log("late:" + document.getElementById("x").textContent); console.log("__DONE__");',
  });
  expect(r.errors).toEqual([]);
  expect(r.logs).toEqual(["early:true", "inline:early:x:</script>", "late:x", DONE]);
});

test("無いファイルは、学習者に分かるエラーになる", async ({ page }) => {
  const r = await runProject(
    page,
    {
      "index.html": '<link rel="stylesheet" href="nope.css"><script type="module" src="main.js"></script>',
      "main.js": 'import { x } from "./lib/none.js"; console.log(x);',
    },
    1_500,
  );
  expect(r.missing).toEqual(["nope.css", "lib/none.js"]);
  expect(r.errors[0]).toBe("見つからないファイルがあります: nope.css, lib/none.js");
});

test("無い・外を指すファイルは、親のオリジンに読みに行かない", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (req) => {
    if (req.url() !== `${ORIGIN}/projects/1/edit`) requested.push(req.url());
  });
  const r = await runProject(
    page,
    {
      "index.html": [
        '<link rel="stylesheet" href="nope.css"><link rel="stylesheet" href="/abs.css">',
        '<script src="../secret.js"></script><script src="gone.js" defer></script>',
        '<script type="module">import "./lib/none.js";</script>',
        '<script type="module">import "/x.js";</script>',
        '<script type="module">import "../outside.js";</script>',
        '<script type="module">import("./dyn.js").catch((e) => console.log("dyn:" + e.name));</script>',
        '<script type="module" src="app.js"></script>',
      ].join("\n"),
      "app.js": 'import "./lib/missing-from-file.js";',
    },
    1_500,
  );
  expect(r.missing).toEqual([
    "nope.css",
    "/abs.css",
    "../secret.js",
    "gone.js",
    "lib/none.js",
    "/x.js",
    "../outside.js",
    "dyn.js",
    "lib/missing-from-file.js",
  ]);
  expect(r.logs).toContain("dyn:TypeError");
  expect(requested).toEqual([]);
});

test("モジュールの中の無限ループも止まる", async ({ page }) => {
  const r = await runProject(
    page,
    {
      "index.html": '<script type="module" src="app.js"></script>',
      "app.js": 'import "./lib/x.js";\nwhile (true) {}',
      "lib/x.js": "",
    },
    5_000,
  );
  expect(r.errors).toContain(LOOP_LIMIT_ERROR);
});
