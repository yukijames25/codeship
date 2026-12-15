import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import type { PhaseVersion } from "../../src/app/development/[phase]/version-list";
import { loadAllPhases } from "../../src/lib/content/phase";
import {
  emptyValues,
  fieldsToBody,
  parseTemplate,
  type FieldValue,
  type FormValues,
  type RepeatEntry,
  type TemplateShape,
} from "../../src/lib/phases/structured";
import { tailwindCss } from "../helpers/tailwind-css";

// 375px の幅（指で押す端末）で、項目ごとの欄と版の一覧が横にはみ出さないかを確かめる（F7 の D15）。
// ログインもサーバーも要らない。部品を HTML にして、本番と同じ Tailwind の CSS と一緒に開く。

const WIDTH = 375;
// 折り返さない長い 1 語（URL）と、長い日本語
const LONG_URL = `https://example.com/${"averyveryverylongpathsegment".repeat(6)}`;
const LONG_JA = "スタッフが希望の日を出し、店長が一覧で見て、シフトを決めるまでを一つの画面で終わらせたい".repeat(2);
const LONG_NAME = `とても長いまとまりの名前${"なまえ".repeat(10)}${"NameWithoutSpaces".repeat(4)}`;

/** どの欄にも長い文を入れた値 */
function longValues(values: FormValues): FormValues {
  const fill = (v: FieldValue): FieldValue => {
    if (typeof v === "string") return `${LONG_JA}\n${LONG_URL}`;
    if (v.length === 0) return v;
    if (typeof v[0] === "string") return (v as string[]).map(() => "1234567890");
    if (Array.isArray(v[0])) return (v as string[][]).map((row) => row.map((_, c) => (c === 0 ? LONG_NAME : LONG_URL)));
    return (v as RepeatEntry[]).map((e) => ({
      name: LONG_NAME,
      values: Object.fromEntries(Object.keys(e.values).map((k) => [k, `${LONG_URL}\n${LONG_JA}`])),
    }));
  };
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fill(v)]));
}

test.use({ viewport: { width: WIDTH, height: 800 }, hasTouch: true });

type Render = (shape: TemplateShape, values: FormValues, versions: PhaseVersion[]) => string;

/**
 * StructuredForm と PhaseVersionList を、react-dom/server で HTML にする関数を作る。
 * Playwright は .tsx の JSX を自分の部品テスト用の形に変えるので、部品は esbuild で束ねてから読む。
 */
async function loadRender(): Promise<Render> {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const out = await build({
    stdin: {
      contents: [
        'import { createElement } from "react";',
        'import { renderToStaticMarkup } from "react-dom/server";',
        'import { StructuredForm } from "@/app/development/[phase]/structured-form";',
        'import { PhaseVersionList } from "@/app/development/[phase]/version-list";',
        // ページ（page.tsx）と同じ外枠に入れる
        "export const render = (shape, values, versions) => renderToStaticMarkup(",
        '  createElement("main", { className: "page max-w-page space-y-10" },',
        "    createElement(StructuredForm, { shape, values, onChange: () => {} }),",
        "    createElement(PhaseVersionList, { versions })));",
      ].join("\n"),
      resolveDir: root,
      loader: "tsx",
    },
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  const mod = { exports: {} as { render?: Render } };
  new Function("module", "exports", "require", out.outputFiles[0].text)(mod, mod.exports, createRequire(root));
  return mod.exports.render!;
}

let css = "";
let render: Render;
test.beforeAll(async () => {
  [css, render] = await Promise.all([tailwindCss(), loadRender()]);
});

for (const phase of loadAllPhases()) {
  test(`375px の幅で、${phase.title}の項目ごとの欄と版の一覧が横にはみ出さない`, async ({ page }) => {
    const shape = parseTemplate(phase.template);
    const values = longValues(emptyValues(shape));
    const body = fieldsToBody(shape, values);
    const html = render(shape, values, [
      { id: "b", no: 2, body, created_at: "2026-12-15T01:00:00Z" },
      { id: "a", no: 1, body: `${LONG_URL}\n${phase.template}`, created_at: "2026-12-14T01:00:00Z" },
    ]);
    await page.setContent(
      `<!doctype html><html lang="ja"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body>${html}</body></html>`,
    );
    // 版の本文も開いて確かめる
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));

    const result = await page.evaluate((width) => {
      const over = [...document.body.querySelectorAll("*")]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0 && r.right > width + 0.5)
        .map(({ el, r }) => `${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""} right=${Math.round(r.right)}`);
      return { scrollWidth: document.documentElement.scrollWidth, over };
    }, WIDTH);

    expect(result.over).toEqual([]);
    expect(result.scrollWidth).toBeLessThanOrEqual(WIDTH);
    // CSS が効いている確かめ: 欄は幅いっぱい、ボタン（足す・消す）は指で押す端末の大きさ（44px）
    const field = await page.locator("textarea, input").last().boundingBox();
    expect(field?.width).toBeGreaterThan(WIDTH / 2);
    for (const box of await Promise.all((await page.locator("button").all()).map((b) => b.boundingBox()))) {
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
  });
}
