import { readFileSync } from "node:fs";
import path from "node:path";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { parsePublicPath, publicFileResponse, publicNotFoundResponse } from "../../src/lib/project/public-host";
import { contentTypeFor } from "../../src/lib/project/files";
import { loadShiftAnswer } from "../helpers/shift-answer";

// 公開ページ（http://<公開ホスト>/p/<公開ID>/...）を、本物のヘッダーと差し込み（publicFileResponse）で配って、
// ページごとに別の不透明なオリジン（sandbox）になること・初心者のコードやシフト管理の答えが壊れないことを確かめる。
// DB は使わない（ファイルはこのテストの中に持つ）。
// page.route で返した応答には、Chromium が CORS の確認をしない（モジュールが ACAO なしでも読めてしまう）ので、
// 公開ホストは本物の HTTP サーバー（127.0.0.1）で配る。CDN の supabase-js だけ page.route で差しかえる。
const SUPABASE_ESM = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
const FAKE_ESM = readFileSync(path.join(process.cwd(), "tests/helpers/fake-supabase.mjs"), "utf8");
const CONFIG_JS = 'export const SUPABASE_URL = "https://fake.supabase.test";\nexport const SUPABASE_ANON_KEY = "fake-anon-key";\n';
const PASS = "ひみつの合言葉をながくします123";
const NAME = "山田 花子";
const LOGIN_PASS = "test-pass-1234";

/** 日本時間の今日から days 日あとの日付（"YYYY-MM-DD"） */
function jstDay(days: number): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000 + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 一覧の label の日付の部分（"1/5(火)"） */
function dayLabel(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}(${"日月火水木金土"[new Date(`${date}T00:00:00Z`).getUTCDay()]})`;
}

/** 店長の「受付の期間」の欄で、明日から2週間の期間を作る（シフトはこの期間の中にしか足せない） */
async function makePeriod(page: Page) {
  const start = jstDay(1);
  const end = jstDay(14);
  await page.locator("#period-start").fill(start);
  await page.locator("#period-end").fill(end);
  await page.locator("#period-deadline").fill(start);
  await page.locator("#period-add-button").click();
  await expect(page.locator("#period-select option", { hasText: `${dayLabel(start)}〜${dayLabel(end)}` })).toBeAttached();
}

/** シフトを1つ足して、店長の一覧に1行だけ出るのを確かめる */
async function addOneShift(page: Page, add: () => Promise<void>) {
  await expect(page.locator("#shift-staff option", { hasText: NAME })).toBeAttached();
  await page.locator("#shift-date").fill(jstDay(1));
  await page.locator("#shift-start").fill("09:00");
  await page.locator("#shift-end").fill("17:00");
  await add();
  const row = page.locator("#shift-table tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row.locator("td")).toHaveText([`${dayLabel(jstDay(1))} 09:00〜17:00 ${NAME}`, ""]);
}

const ID_A = "AAAAAAAAAAAAAAAAAAAAAA";
const ID_B = "BBBBBBBBBBBBBBBBBBBBBB";
/** LEARNER_FILES と同じ中身だが、JS の応答から Access-Control-Allow-Origin を外して配る */
const ID_NOCORS = "NNNNNNNNNNNNNNNNNNNNNN";
const ID_ANSWER = "TTTTTTTTTTTTTTTTTTTTTT";
const ID_SUPA = "SSSSSSSSSSSSSSSSSSSSSS";

/** 初心者が書きそうな、localStorage をそのまま使うページ（2ページ・CSS・モジュールの JS つき） */
const LEARNER_FILES: Record<string, string> = {
  "index.html": `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><title>A</title><link rel="stylesheet" href="style.css">
<script>
  localStorage.setItem("count", "1");
  sessionStorage.setItem("s", "x");
  document.cookie = "a=1";
  window.classicResult = localStorage.getItem("count") + "|" + sessionStorage.getItem("s") + "|" + document.cookie;
</script>
<script type="module" src="app.js"></script></head>
<body><h1 id="title">A</h1><p id="out"></p><a id="next" href="page2.html">次へ</a></body></html>`,
  "style.css": "h1 { color: rgb(1, 2, 3); }",
  "app.js": 'import { label } from "./lib/label.js";\ndocument.getElementById("out").textContent = label + localStorage.getItem("count");\n',
  "lib/label.js": 'export const label = "読めた:";\n',
  "page2.html": '<p id="p2">2ページ目</p><script>document.getElementById("p2").dataset.origin = window.origin;</script>',
};

const PROJECTS: Record<string, Record<string, string>> = {
  [ID_A]: LEARNER_FILES,
  [ID_NOCORS]: LEARNER_FILES,
  [ID_B]: { "index.html": '<!doctype html><p id="b">B のページ</p><script>localStorage.setItem("secret", "B")</script>' },
  [ID_ANSWER]: loadShiftAnswer(),
  [ID_SUPA]: { ...loadShiftAnswer(), "config.js": CONFIG_JS },
};

/** 公開ホストの1つのリクエスト。ルーティングは本番の parsePublicPath、応答は本番の publicFileResponse / publicNotFoundResponse */
function publicHostResponse(pathname: string): Response {
  // 公開ホストの本当のオリジンに、昔の（sandbox の前の）ログイン状態が残っているつもりのページ
  if (pathname === "/seed.html") {
    return new Response('<script>localStorage.setItem("sb-session", "token-of-someone")</script>', {
      headers: { "Content-Type": "text/html" },
    });
  }
  const parsed = parsePublicPath(pathname);
  if (parsed?.kind !== "file") return publicNotFoundResponse();
  const files = PROJECTS[parsed.publicId];
  const name = parsed.path || "index.html";
  if (!files || !Object.hasOwn(files, name)) return publicNotFoundResponse();
  const res = publicFileResponse({ body: files[name], contentType: contentTypeFor(name) });
  if (parsed.publicId === ID_NOCORS) res.headers.delete("access-control-allow-origin");
  return res;
}

let server: Server;
let HOST = "";

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const r = publicHostResponse(new URL(req.url ?? "/", "http://x").pathname);
    void r.text().then((body) => {
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  HOST = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const url = (id: string, file = "") => `${HOST}/p/${id}/${file}`;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test.describe("公開ページの sandbox", () => {
  test.setTimeout(60_000);

  test("ページは不透明なオリジン。localStorage・sessionStorage・cookie を使うコードも落ちず、CSS・モジュール・2ページ目も動く", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.goto(url(ID_A));
    await expect(page.locator("#out")).toHaveText("読めた:1");
    expect(await page.evaluate(() => window.origin)).toBe("null");
    expect(await page.evaluate(() => (window as unknown as { classicResult: string }).classicResult)).toBe("1|x|");
    // doctype のすぐあとに入れるので、互換モードにならない
    expect(await page.evaluate(() => document.compatMode)).toBe("CSS1Compat");
    await expect(page.locator("#title")).toHaveCSS("color", "rgb(1, 2, 3)");
    await page.locator("#next").click();
    await expect(page.locator("#p2")).toHaveAttribute("data-origin", "null");
    expect(errors).toEqual([]);
  });

  test("JS の CORS が無いと、sandbox のページはモジュールを読めない（CSS と classic script は読める）", async ({ page }) => {
    await page.goto(url(ID_NOCORS));
    await expect(page.locator("#title")).toHaveCSS("color", "rgb(1, 2, 3)");
    expect(await page.evaluate(() => (window as unknown as { classicResult: string }).classicResult)).toBe("1|x|");
    await page.waitForTimeout(500);
    await expect(page.locator("#out")).toHaveText("");
  });

  test("ほかのプロジェクトの保存・公開ホストに残った保存は読めず、window.open・iframe で開いたページも操作できない", async ({
    page,
  }) => {
    const errors = collectErrors(page);

    await page.goto(`${HOST}/seed.html`);
    expect(await page.evaluate(() => localStorage.getItem("sb-session"))).toBe("token-of-someone");

    await page.goto(url(ID_B));
    expect(await page.evaluate(() => localStorage.getItem("secret"))).toBe("B");

    await page.goto(url(ID_A));
    // A の保存は、A が自分で入れた "count" だけ
    expect(
      await page.evaluate(() => [localStorage.getItem("secret"), localStorage.getItem("sb-session"), localStorage.length]),
    ).toEqual([null, null, 1]);

    // A から B を window.open しても、B の DOM・保存には届かない
    const popupPromise = page.waitForEvent("popup");
    await page.evaluate((target) => {
      (window as unknown as { opened: Window | null }).opened = window.open(target);
    }, url(ID_B));
    const popup = await popupPromise;
    await expect(popup.locator("#b")).toBeVisible();
    expect(await popup.evaluate(() => window.origin)).toBe("null");
    const reach = await page.evaluate(() => {
      const w = (window as unknown as { opened: Window }).opened;
      const tries: Array<() => unknown> = [() => w.document.body.innerHTML, () => w.localStorage.getItem("secret"), () => w.location.href];
      return tries.map((f) => {
        try {
          return `読めた: ${String(f())}`;
        } catch (e) {
          return (e as Error).name;
        }
      });
    });
    expect(reach).toEqual(["SecurityError", "SecurityError", "SecurityError"]);

    // iframe には入れない（frame-ancestors 'none'）
    const framed = await page.evaluate(async (target) => {
      const iframe = document.createElement("iframe");
      iframe.src = target;
      document.body.appendChild(iframe);
      await new Promise((r) => setTimeout(r, 1000));
      try {
        return iframe.contentDocument === null ? "null" : "読めた";
      } catch (e) {
        return (e as Error).name;
      }
    }, url(ID_B));
    expect(framed).toBe("null");
    expect(page.frames().some((f) => f.url().startsWith(url(ID_B)) && f !== page.mainFrame())).toBe(false);
    expect(errors).toEqual([]);
  });

  test("シフト管理の答え（お試しモード）が、390px の公開ページで動く", async ({ page }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route(SUPABASE_ESM, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: 'export function createClient() { throw new Error("テストでは Supabase を使いません"); }',
      }),
    );
    await page.goto(url(ID_ANSWER));
    expect(await page.evaluate(() => window.origin)).toBe("null");
    await page.getByRole("button", { name: "お試しモードで使う" }).click();
    await page.locator("#setup-pass1").fill(PASS);
    await page.locator("#setup-pass2").fill(PASS);
    await page.getByRole("button", { name: "合言葉を決める" }).click();
    await expect(page.locator("#manager-section")).toBeVisible();
    await makePeriod(page);
    await page.locator("#staff-name").fill(NAME);
    await page.getByRole("button", { name: "スタッフを足す" }).click();
    await addOneShift(page, () => page.getByRole("button", { name: "シフトを足す" }).click());
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test("シフト管理の答え（Supabase・偽物）: 店長がログインして足せる。読みこみ直すとログインからやり直し", async ({ page }) => {
    const errors = collectErrors(page);
    await page.route(SUPABASE_ESM, (route) =>
      route.fulfill({ contentType: "text/javascript; charset=utf-8", headers: { "Access-Control-Allow-Origin": "*" }, body: FAKE_ESM }),
    );
    await page.goto(url(ID_SUPA));
    expect(await page.evaluate(() => window.origin)).toBe("null");

    await expect(page.locator("#login-screen")).toBeVisible();
    await page.locator("#login-email").fill("manager@example.test");
    await page.locator("#login-password").fill(LOGIN_PASS);
    await page.locator("#login-button").click();
    await expect(page.locator("#setup-screen")).toBeVisible();
    await page.locator("#setup-pass1").fill(PASS);
    await page.locator("#setup-pass2").fill(PASS);
    await page.locator("#setup-button").click();
    await expect(page.locator("#main-screen")).toBeVisible();
    await expect(page.locator("#manager-section")).toBeVisible();
    await makePeriod(page);
    await page.locator("#staff-name").fill(NAME);
    await page.locator("#staff-button").click();
    await addOneShift(page, () => page.locator("#shift-button").click());

    // ログイン状態はメモリだけ（この設計で決めたこと）。読みこみ直すと、ログインの画面に戻る
    await page.reload();
    await expect(page.locator("#login-screen")).toBeVisible();
    await expect(page.locator("#main-screen")).toBeHidden();
    expect(errors).toEqual([]);
  });
});
