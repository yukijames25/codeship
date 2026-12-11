import { expect, test, type Frame, type Page } from "@playwright/test";
import { buildPreviewHtml } from "../../src/lib/project/preview";
import { loadProjectTemplate } from "../../src/lib/project/templates";
import { loadShiftAnswer } from "../helpers/shift-answer";
import { buildSrcdoc } from "../../src/lib/runner/srcdoc";

// シフト管理のメンター用の答え（templates/shift-app-answer）と、学習者に渡すひな形を、本物のブラウザ（Chromium）で確かめる。
// Supabase は使わない（お試しモード）。
// 1. codeship のプレビューと同じ組み立て（buildPreviewHtml → buildSrcdoc を sandbox の iframe の srcdoc に）
// 2. ひな形のファイルを、決まったオリジンのパスにそのまま配る（公開ページと同じ形）
const ORIGIN = "http://localhost:4391";
const SUPABASE_ESM = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
const PASS = "ひみつの合言葉をながくします123";
const NAME = "山田 花子";
const TYPES: Record<string, string> = { html: "text/html", css: "text/css", js: "text/javascript" };

/** CDN の supabase-js を偽物にする（ネットにつながない。お試しモードでは使わない） */
async function stubSupabase(page: Page) {
  await page.route(SUPABASE_ESM, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: 'export function createClient() { throw new Error("テストでは Supabase を使いません"); }',
    }),
  );
}

/** ひな形のファイルと、iframe を置く親ページを配る */
async function serveTemplate(page: Page) {
  const files = loadShiftAnswer();
  await stubSupabase(page);
  await page.route(`${ORIGIN}/**`, (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name === "parent.html") {
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><iframe sandbox="allow-scripts" src="/index.html" style="width:390px;height:800px;border:0"></iframe>',
      });
    }
    if (!(name in files)) return route.fulfill({ status: 404, body: "not found" });
    return route.fulfill({
      contentType: `${TYPES[name.split(".").pop() ?? ""]}; charset=utf-8`,
      // sandbox の iframe はオリジンを持たないので、モジュールの読みこみに CORS が要る
      headers: { "Access-Control-Allow-Origin": "*" },
      body: files[name],
    });
  });
}

/** codeship のプレビューと同じ組み立てで、sandbox="allow-scripts" の iframe に入れて、その frame を返す */
async function openPreview(page: Page, files: Record<string, string>, readySelector: string): Promise<Frame> {
  // crypto.subtle は安全なコンテキストでだけ使えるので、親は https にする（中身は route で返す）
  const parent = "https://codeship.test";
  await page.route(`${parent}/**`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>parent</title><div id=box></div>" }),
  );
  await page.goto(`${parent}/projects/1/edit`);
  const preview = buildPreviewHtml(files);
  expect(preview.missing).toEqual([]);
  const srcdoc = buildSrcdoc({ html: preview.html, css: "", js: "" }, "preview-run");
  await page.evaluate((srcdoc) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.style.cssText = "width:390px;height:800px;border:0";
    iframe.srcdoc = srcdoc;
    document.getElementById("box")!.appendChild(iframe);
  }, srcdoc);
  await expect(page.frameLocator("iframe").locator(readySelector)).toBeVisible();
  const frame = page.frames().find((f) => f !== page.mainFrame());
  if (!frame) throw new Error("iframe が見つかりません");
  return frame;
}

/** 日本時間の今日から days 日あとの日付（"YYYY-MM-DD"） */
function jstDay(days: number): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000 + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" の曜日（"日"〜"土"） */
function weekdayOf(date: string): string {
  return "日月火水木金土"[new Date(`${date}T00:00:00Z`).getUTCDay()];
}

/** 一覧の label の日付の部分（"1/5(火)"） */
function dayLabel(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}(${weekdayOf(date)})`;
}

/** 店長の「受付の期間」の欄で期間を作る */
async function makePeriod(target: Page | Frame, start: string, end: string, deadline: string) {
  await target.locator("#period-start").fill(start);
  await target.locator("#period-end").fill(end);
  await target.locator("#period-deadline").fill(deadline);
  await target.locator("#period-add-button").click();
  await expect(target.locator("#period-select option", { hasText: `${dayLabel(start)}〜${dayLabel(end)}` })).toBeAttached();
  await expect(target.locator("#message")).toHaveText("");
}

/** お試しモードで合言葉を決め、期間と「山田 花子」とシフトを足して、店長の一覧に出るのを確かめる */
async function addShiftInTrial(target: Page | Frame, { doubleTapSetup = false } = {}) {
  await expect(target.getByText("config.js に Supabase の URL とキーを書いてください")).toBeVisible();
  await target.getByRole("button", { name: "お試しモードで使う" }).click();
  await target.locator("#setup-pass1").fill("short");
  await target.locator("#setup-pass2").fill("short");
  await target.getByRole("button", { name: "合言葉を決める" }).click();
  await expect(target.getByText("合言葉は12文字以上にしてください")).toBeVisible();
  await target.locator("#setup-pass1").fill(PASS);
  await target.locator("#setup-pass2").fill(PASS);
  // 2回押しても、合言葉の設定は1回だけ（2回目は処理の途中なので無視される）
  await target.getByRole("button", { name: "合言葉を決める" }).click({ clickCount: doubleTapSetup ? 2 : 1 });
  // お試しの最初の役は店長なので、店長の区切りが出ている
  await expect(target.locator("#manager-section")).toBeVisible();
  await makePeriod(target, jstDay(1), jstDay(14), jstDay(1));
  await target.locator("#staff-name").fill(NAME);
  await target.getByRole("button", { name: "スタッフを足す" }).click();
  await expect(target.locator("#shift-staff option", { hasText: NAME })).toBeAttached();
  await target.locator("#shift-date").fill(jstDay(1));
  await target.locator("#shift-start").fill("09:00");
  await target.locator("#shift-end").fill("17:00");
  await target.getByRole("button", { name: "シフトを足す" }).click();
  const row = target.locator("#shift-table tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row.locator("td")).toHaveText([`${dayLabel(jstDay(1))} 09:00〜17:00 ${NAME}`, ""]);
  await expect(target.locator("#message")).toHaveText("");
}

/** 横にスクロールしないこと */
async function expectNoHorizontalScroll(target: Page | Frame) {
  const overflow = await target.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** ブラウザの保存の中身を、1つの文字列にする（codeship の差しこむ代わりの localStorage でも使える length / key で読む） */
async function dumpStorage(target: Page | Frame) {
  return target.evaluate(() => {
    const lines: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? "";
      lines.push(`${k}=${localStorage.getItem(k)}`);
    }
    return lines.join("\n");
  });
}

test.describe("シフト管理（メンター用の答え）", () => {
  test.setTimeout(60_000);

  test("codeship のプレビュー（buildPreviewHtml → srcdoc）で、お試しモードで名前を足して一覧に出せる", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await stubSupabase(page);
    const frame = await openPreview(page, loadShiftAnswer(), "#trial-button");
    await addShiftInTrial(frame, { doubleTapSetup: true });
    await expectNoHorizontalScroll(frame);
    // 名前と合言葉は、プレビューの保存（codeship が差しこむ localStorage の代わり）に平文で入らない
    const stored = await dumpStorage(frame);
    expect(stored).toContain("v1.");
    expect(stored).not.toContain("山田");
    expect(stored).not.toContain(PASS);
    expect(errors).toEqual([]);
  });

  test("sandbox の iframe（オリジンなし）でも、お試しモードで名前を足して一覧に出せる", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await serveTemplate(page);
    await page.goto(`${ORIGIN}/parent.html`);
    const frame = page.frameLocator("iframe");
    await expect(frame.getByText("config.js に Supabase の URL とキーを書いてください")).toBeVisible();
    const inner = page.frames().find((f) => f.url().endsWith("/index.html"));
    if (!inner) throw new Error("iframe が見つかりません");
    await addShiftInTrial(inner);
    await expectNoHorizontalScroll(inner);
    expect(errors).toEqual([]);
  });

  test("公開ページの形（幅 390px）で動き、ブラウザには名前も合言葉も平文で残らない", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await serveTemplate(page);
    await page.goto(`${ORIGIN}/index.html`);
    await addShiftInTrial(page, { doubleTapSetup: true });
    await expectNoHorizontalScroll(page);
    const stored = await dumpStorage(page);
    expect(stored).toContain("shift-trial:");
    expect(stored).toContain("v1.");
    expect(stored).not.toContain("山田");
    expect(stored).not.toContain(PASS);

    // 読みこみ直すと合言葉を聞かれ、正しい合言葉で名前が戻る
    await page.reload();
    await page.getByRole("button", { name: "お試しモードで使う" }).click();
    await page.locator("#unlock-pass").fill("ちがう合言葉をながくします999");
    await page.getByRole("button", { name: "ひらく" }).click();
    await expect(page.getByText("合言葉が違います")).toBeVisible();
    await page.locator("#unlock-pass").fill(PASS);
    await page.getByRole("button", { name: "ひらく" }).click();
    await expect(page.locator("#shift-table td", { hasText: NAME })).toBeVisible();

    // ログアウトで最初の画面へ戻る
    await page.getByRole("button", { name: "ログアウト" }).click();
    await expect(page.getByRole("button", { name: "お試しモードで使う" })).toBeVisible();
  });

  test("お試しで、役の切りかえ・名前・期間・全体表の不足・しめきり・人数・外す・時間を変えるが通る", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: 390, height: 844 });
    await serveTemplate(page);
    await page.goto(`${ORIGIN}/index.html`);
    const SATO = "さとう";
    const TANAKA = "たなか";
    const msg = page.locator("#message");
    const switchRole = async (role: "manager" | "member") => {
      await page.locator("#trial-role").selectOption(role);
      await page.locator("#trial-role-button").click();
      await expect(page.locator("#tab-manager")).toBeVisible({ visible: role === "manager" });
      await expect(msg).toHaveText("");
    };
    const claim = async (name: string) => {
      await expect(page.locator("#claim-box")).toBeVisible();
      await page.locator("#claim-select").selectOption({ label: name });
      await page.locator("#claim-button").click();
      await expect(page.locator("#claim-box")).toBeHidden();
      await expect(msg).toHaveText("");
    };
    const addMine = async (date: string) => {
      await page.locator("#my-date").fill(date);
      await page.locator("#my-start").fill("09:00");
      await page.locator("#my-end").fill("17:00");
      await page.locator("#my-button").click();
      await expect(page.locator("#my-list li", { hasText: `${dayLabel(date)} 09:00〜17:00` })).toHaveCount(1);
      await expect(msg).toHaveText("");
    };
    const boardRow = (date: string) => page.locator("#board-table tbody tr", { hasText: dayLabel(date) });

    // 合言葉を決める（最初の役は店長）
    await page.getByRole("button", { name: "お試しモードで使う" }).click();
    await page.locator("#setup-pass1").fill(PASS);
    await page.locator("#setup-pass2").fill(PASS);
    await page.getByRole("button", { name: "合言葉を決める" }).click();
    await expect(page.locator("#trial-row")).toBeVisible();
    await expect(page.locator("#tab-manager")).toBeVisible();
    // 期間が無いときの文
    await expect(page.locator("#period-empty")).toBeVisible();

    // 店長: 名前を2人と、期間（あしたから14日、しめきり あした）
    for (const name of [SATO, TANAKA]) {
      await page.locator("#staff-name").fill(name);
      await page.locator("#staff-button").click();
      await expect(page.locator("#shift-staff option", { hasText: name })).toBeAttached();
    }
    await makePeriod(page, jstDay(1), jstDay(14), jstDay(1));
    await expect(page.locator("#period-empty")).toBeHidden();

    // スタッフに切りかえると、店長の区切りが消え、名前をえらぶ欄が出る
    await switchRole("member");
    await expect(page.locator("#manager-section")).toBeHidden();
    await expect(page.locator("#staff-name")).toBeHidden();
    await claim(SATO);
    await expect(page.locator("#entry-status")).toContainText("分は");
    await expect(page.locator("#entry-box")).toBeVisible();
    // あさってと、その2日あとに入れる（おそい日を先に）
    await addMine(jstDay(4));
    await addMine(jstDay(2));
    await expect(page.locator("#my-list li").first()).toContainText(dayLabel(jstDay(2)));

    // みんな: 入れた日は不足が空、だれもいない日は赤の -1
    await page.locator("#tab-all").click();
    await expect(page.locator("#all-section")).toBeVisible();
    await expect(page.locator("#me-section")).toBeHidden();
    await expect(page.locator("#board-table tbody tr")).toHaveCount(14);
    await expect(boardRow(jstDay(2)).locator("td")).toHaveText([dayLabel(jstDay(2)), `${SATO} 09:00〜17:00`, ""]);
    await expect(boardRow(jstDay(1)).locator("td").nth(2)).toHaveText("-1");
    await expect(boardRow(jstDay(1)).locator("td").nth(2)).toHaveClass(/short/);
    await expect(boardRow(jstDay(2)).locator("td").nth(2)).not.toHaveClass(/short/);

    // 店長: しめきりがきのうの2つめの期間を作る
    await switchRole("manager");
    await makePeriod(page, jstDay(15), jstDay(21), jstDay(-1));

    // スタッフで2つめの期間を表示すると、入力の欄が隠れて「しめきりました」
    await switchRole("member");
    await claim(SATO);
    const second = await page.locator("#period-select option").nth(1).getAttribute("value");
    await page.locator("#period-select").selectOption(second ?? "");
    await page.locator("#period-button").click();
    await expect(page.locator("#entry-status")).toHaveText("しめきりました");
    await expect(page.locator("#entry-box")).toBeHidden();
    // ほかのボタンを押したあとも隠れたまま（2回押し防止が disabled を戻しても）
    await page.locator("#cancel-button").click();
    await expect(msg).toHaveText("シフトをえらんでください");
    await expect(page.locator("#entry-box")).toBeHidden();
    // 1つめの期間に戻すと、また入れられる
    const first = await page.locator("#period-select option").nth(0).getAttribute("value");
    await page.locator("#period-select").selectOption(first ?? "");
    await page.locator("#period-button").click();
    await expect(page.locator("#entry-box")).toBeVisible();

    // 店長: だれもいない日（あした）の曜日を2人にすると -2
    await switchRole("manager");
    await page.locator("#weekday-select").selectOption(weekdayOf(jstDay(1)));
    await page.locator("#weekday-required").fill("2");
    await page.locator("#weekday-button").click();
    await expect(msg).toHaveText("");
    await page.locator("#tab-all").click();
    await expect(boardRow(jstDay(1)).locator("td").nth(2)).toHaveText("-2");

    // 店長: あさってのシフトを外すと、全体表から消えて不足が出て、一覧に「外した」
    await page.locator("#tab-manager").click();
    await page.locator("#trim-select").selectOption({ label: `${dayLabel(jstDay(2))} 09:00〜17:00 ${SATO}` });
    await page.locator("#cut-button").click();
    await expect(msg).toHaveText("");
    const cutRow = page.locator("#shift-table tbody tr", { hasText: dayLabel(jstDay(2)) });
    await expect(cutRow.locator("td").nth(1)).toHaveText("外した");
    await expect(page.locator("#trim-select option", { hasText: dayLabel(jstDay(2)) })).toHaveCount(0);
    // もう1つのシフトの時間を変える
    await page.locator("#trim-select").selectOption({ label: `${dayLabel(jstDay(4))} 09:00〜17:00 ${SATO}` });
    await page.locator("#trim-start").fill("09:00");
    await page.locator("#trim-end").fill("13:00");
    await page.locator("#time-button").click();
    await expect(msg).toHaveText("");
    await expect(page.locator("#shift-table tbody tr", { hasText: dayLabel(jstDay(4)) }).locator("td")).toHaveText([
      `${dayLabel(jstDay(4))} 09:00〜13:00 ${SATO}`,
      "時間を変えた",
    ]);
    await page.locator("#tab-all").click();
    await expect(boardRow(jstDay(2)).locator("td").nth(1)).toHaveText("");
    await expect(boardRow(jstDay(2)).locator("td").nth(2)).toHaveText("-1");
    await expect(boardRow(jstDay(4)).locator("td").nth(1)).toHaveText(`${SATO} 09:00〜13:00`);

    // スタッフで同じ名前をえらび直すと、「店長が外しました」「店長が時間を変えました」
    await switchRole("member");
    await claim(SATO);
    await expect(page.locator("#my-list li", { hasText: dayLabel(jstDay(2)) })).toContainText("店長が外しました");
    await expect(page.locator("#my-list li", { hasText: dayLabel(jstDay(4)) })).toContainText("店長が時間を変えました");
    // 外された行も、時間を変えられた行も、取り消しの select には出ない
    await expect(page.locator("#cancel-select option")).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    // 読みこみ直しても、役（スタッフ）が残る
    await page.reload();
    await page.getByRole("button", { name: "お試しモードで使う" }).click();
    await page.locator("#unlock-pass").fill(PASS);
    await page.getByRole("button", { name: "ひらく" }).click();
    await expect(page.locator("#me-section")).toBeVisible();
    await expect(page.locator("#trial-role")).toHaveValue("member");
    await expect(page.locator("#tab-manager")).toBeHidden();
    await expect(page.locator("#manager-section")).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test("学習者に渡すシフトのひな形は、ネットなしでもプレビューでエラーなく開き、部品が使える", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  // ステップ1〜5はネットなしで動く: 親ページ以外への読みこみを数える（supabase-js の CDN も含む）
  const external: string[] = [];
  page.on("request", (r) => {
    if (!/^(https:\/\/codeship\.test\/|data:|about:)/.test(r.url())) external.push(r.url());
  });
  await page.route("https://cdn.jsdelivr.net/**", (route) => route.abort());
  const files = loadProjectTemplate("shift");
  // 学習者がステップ1で書きはじめたつもりで、import した部品が関数として見えるかを画面に出す
  files["app.js"] += '\ndocument.querySelector("main").append(" " + typeof setupWorkspace + " " + typeof createLocalBackend);\n';
  const frame = await openPreview(page, files, "h1");
  await expect(frame.locator("h1")).toHaveText("シフト管理");
  await expect(frame.locator("main")).toContainText("function function");
  await expectNoHorizontalScroll(frame);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
