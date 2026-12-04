import type { ElementHandle, Frame, JSHandle, Page } from "@playwright/test";
import type { RunResult } from "../../src/lib/runner/srcdoc";
import { LOOP_LIMIT_ERROR } from "../../src/lib/runner/srcdoc";
import { runErrorText } from "../../src/lib/screen-text";

/** 種類ごとに、ページの順で先頭からいくつ試すか */
export const OPERATE_LIMIT = 5;
/** ボタンを押したあと、結果を見るまで待つ時間 */
export const OPERATE_WAIT_MS = 300;
/** 試し全体の上限。これを超えたら試しは打ち切り、結果は出さない（呼んだ側が節を省く） */
export const OPERATE_BUDGET_MS = 15_000;
const ACTION_TIMEOUT_MS = 1000;

export interface OperationFacts {
  labels: { text: string; control: string | null }[];
  /** id のある入力欄のうち、つながった名札が無いもの（「入力欄（id="x"）」の形） */
  unlabeled: string[];
  numbers: { name: string; value: string }[];
  buttons: { text: string; pressed: boolean; logs: string[]; errors: string[]; pageChanged: boolean }[];
}

const BUTTON_SELECTOR = 'button, input[type="button"], input[type="submit"]';

/** frame の中で、要素を「入力欄（id="x"）」のように言う関数の本体（evaluate に渡す文字列で使う） */
const DESCRIBE_SRC = `function describeControl(el) {
  var tag = el.tagName.toLowerCase();
  var kind = tag === "input" || tag === "textarea" || tag === "select" ? "入力欄" : tag === "button" ? "ボタン" : tag;
  if (el.id) return kind + "（id=\\"" + el.id + "\\"）";
  if (el.getAttribute("type")) return kind + "（type=\\"" + el.getAttribute("type") + "\\"）";
  return kind;
}`;

/**
 * frame の中で console.log・console.info・console.error とエラーを window.__simOps に記録する本体
 * （引数 limitError。new Function で作る）。evaluate に渡す関数の中に名前付きの関数を書くと、tsx（esbuild）が
 * __name(...) で包み、iframe の中には __name が無いので投げる（Playwright の変換では起きない）。そのため文字列にする
 */
const RECORD_SRC = `var rec = (window.__simOps = { logs: [], errors: [] });
function fmt(v) {
  if (typeof v === "string") return v;
  if (v !== null && typeof v === "object" && typeof v.name === "string" && typeof v.message === "string") {
    return v.name + ": " + v.message;
  }
  try {
    var j = JSON.stringify(v);
    if (j !== undefined) return j;
  } catch (e) {}
  try {
    return String(v);
  } catch (e) {
    return Object.prototype.toString.call(v);
  }
}
function join(args) {
  return Array.prototype.map.call(args, fmt).join(" ");
}
console.log = function () { rec.logs.push(join(arguments)); };
console.info = function () { rec.logs.push(join(arguments)); };
console.error = function () { rec.errors.push(join(arguments)); };
window.addEventListener("error", function (e) {
  var err = e.error;
  var isErr = err !== null && typeof err === "object" && typeof err.message === "string";
  if (isErr && err.message === limitError) rec.errors.push(limitError);
  else rec.errors.push(isErr ? err.name + ": " + err.message : String(e.message || "Error"));
});`;

// 注意: frame.evaluate / evaluateHandle に渡すコールバックの中で、名前付きの内部関数や関数を入れた const を作らないこと。
// tsx（esbuild の keep-names）が `__name` で包み、iframe の中には `__name` が無いので落ちる。
// そういう処理は RECORD_SRC / DESCRIBE_SRC のように文字列の本体にする。
async function probe(frame: Frame): Promise<OperationFacts> {
  const labels: OperationFacts["labels"] = await frame.evaluate(
    ({ src, limit }) => {
      const describeControl = new Function(`${src}; return describeControl;`)() as (e: Element) => string;
      return Array.from(document.querySelectorAll("label"))
        .slice(0, limit)
        .map((l) => ({
          text: (l.textContent ?? "").trim() || "（文字なし）",
          control: l.control ? describeControl(l.control) : null,
        }));
    },
    { src: DESCRIBE_SRC, limit: OPERATE_LIMIT },
  );

  const unlabeled: string[] = await frame.evaluate(
    ({ src, limit }) => {
      const describeControl = new Function(`${src}; return describeControl;`)() as (e: Element) => string;
      return Array.from(document.querySelectorAll("input[id], textarea[id], select[id]"))
        .filter((el) => {
          const type = el instanceof HTMLInputElement ? el.type : "";
          if (["button", "submit", "reset", "hidden", "image"].includes(type)) return false;
          const ls = (el as HTMLInputElement).labels;
          return !ls || ls.length === 0;
        })
        .slice(0, limit)
        .map((el) => describeControl(el));
    },
    { src: DESCRIBE_SRC, limit: OPERATE_LIMIT },
  );

  // 記録だけする関数に置きかえる（ランナーと同じ書き方）
  await frame.evaluate(
    ({ src, limitError }) => {
      new Function("limitError", src)(limitError);
    },
    { src: RECORD_SRC, limitError: LOOP_LIMIT_ERROR },
  );

  const numbers: OperationFacts["numbers"] = [];
  // type の値（プロパティ）が number の input の、input 全体の中での位置
  const numberAt: { index: number; name: string }[] = await frame.evaluate(
    ({ src, limit }) => {
      const describeControl = new Function(`${src}; return describeControl;`)() as (e: Element) => string;
      const out: { index: number; name: string }[] = [];
      Array.from(document.querySelectorAll("input")).forEach((el, index) => {
        if (el.type === "number" && out.length < limit) out.push({ index, name: describeControl(el) });
      });
      return out;
    },
    { src: DESCRIBE_SRC, limit: OPERATE_LIMIT },
  );
  for (const { index, name } of numberAt) {
    const loc = frame.locator("input").nth(index);
    let value = "";
    try {
      await loc.pressSequentially("あ", { timeout: ACTION_TIMEOUT_MS });
      value = await loc.inputValue({ timeout: ACTION_TIMEOUT_MS });
    } catch {
      value = "";
    }
    numbers.push({ name, value });
  }

  const buttons: OperationFacts["buttons"] = [];
  const found = await frame.evaluateHandle(
    ({ sel, limit }) => Array.from(document.querySelectorAll(sel)).slice(0, limit),
    { sel: BUTTON_SELECTOR, limit: OPERATE_LIMIT },
  );
  for (const h of await toHandles(found)) {
    const text = await h.evaluate((el) => {
      const t = el instanceof HTMLInputElement ? el.value : (el as HTMLElement).innerText;
      return (t ?? "").trim() || "（文字なし）";
    });
    const before = await frame.evaluate(() => document.body.innerText);
    const mark = await frame.evaluate(() => {
      const r = (window as unknown as { __simOps: { logs: string[]; errors: string[] } }).__simOps;
      return { logs: r.logs.length, errors: r.errors.length };
    });
    let pressed = true;
    try {
      await h.click({ timeout: ACTION_TIMEOUT_MS });
    } catch {
      pressed = false;
    }
    await frame.waitForTimeout(OPERATE_WAIT_MS);
    const after = await frame.evaluate(
      (m) => {
        const r = (window as unknown as { __simOps: { logs: string[]; errors: string[] } }).__simOps;
        return { logs: r.logs.slice(m.logs), errors: r.errors.slice(m.errors), text: document.body.innerText };
      },
      mark,
    );
    buttons.push({
      text,
      pressed,
      logs: after.logs,
      errors: after.errors,
      pageChanged: after.text !== before,
    });
  }
  return { labels, unlabeled, numbers, buttons };
}

async function toHandles(arr: JSHandle): Promise<ElementHandle<HTMLElement>[]> {
  const props = await arr.getProperties();
  return [...props.values()].map((p) => p.asElement() as ElementHandle<HTMLElement> | null).filter((e): e is ElementHandle<HTMLElement> => e !== null);
}

/**
 * 使い捨ての iframe の中で、名札・数の入力欄・ボタンを試した事実を集める。
 * 全体が OPERATE_BUDGET_MS を超えたら、止まったことを示すエラーで終わる（ぶら下がらない）。
 */
/** 上限を超えたあとも、負けた側の probe は browser を閉じるまで裏で動く。超えたページは使い回さないこと */
export async function probeOperations(frame: Frame): Promise<OperationFacts> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("CODESHIP_PROBE_LIMIT")), OPERATE_BUDGET_MS);
  });
  try {
    return await Promise.race([probe(frame), limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** 事実を、学習者に見せる文にする。何も無ければ "" */
export function formatOperations(f: OperationFacts): string {
  const lines: string[] = [];
  for (const l of f.labels) {
    lines.push(
      l.control
        ? `名札『${l.text}』を押すと: ${l.control}にカーソルが入ります`
        : `名札『${l.text}』を押すと: どの入力欄にもカーソルは入りません`,
    );
  }
  for (const u of f.unlabeled) lines.push(`${u}には、押すとカーソルが入る名札がありません`);
  for (const n of f.numbers) {
    lines.push(
      n.value === ""
        ? `${n.name}に「あ」を打つと: 何も入りません（空のままです）`
        : `${n.name}に「あ」を打つと: 「${n.value}」が入りました`,
    );
  }
  for (const b of f.buttons) {
    if (!b.pressed) lines.push(`ボタン『${b.text}』を押せませんでした`);
    else if (b.errors.length > 0)
      lines.push(`ボタン『${b.text}』を押すと: エラーが出ました: ${runErrorText(b.errors[0])}`);
    else if (b.logs.length > 0)
      lines.push(`ボタン『${b.text}』を押すと: 出力に${b.logs.map((l) => `「${l}」`).join("")}が出ました`);
    else if (b.pageChanged) lines.push(`ボタン『${b.text}』を押すと: ページの文字が変わりました（出力はありません）`);
    else lines.push(`ボタン『${b.text}』を押すと: 出力もページの文字も変わりませんでした`);
  }
  if (lines.length === 0) return "";
  return `■ 操作の結果（道具が、同じコードをもう一度動かして試しました。採点には入りません）\n${lines.join("\n")}`;
}

/**
 * 採点の結果（graded）が決まったあとに、同じコードを使い捨ての iframe でもう一度動かして試す。
 * graded は変えずに返す。再実行が時間切れ・試しが失敗・上限超えのときは、onOperations を呼ばない（節を省く）。
 * 試しが失敗・上限超えのときは、そのエラーの文を onError に渡す（記録用。学習者には見せない）。
 */
export async function operateAfter(
  page: Page,
  rerun: () => Promise<RunResult>,
  graded: RunResult,
  onOperations: (f: OperationFacts) => void,
  onError?: (message: string) => void,
): Promise<RunResult> {
  try {
    const again = await rerun();
    if (again.timedOut) return graded;
    const handle = await page.locator("#box iframe").elementHandle();
    const frame = await handle?.contentFrame();
    if (frame) onOperations(await probeOperations(frame));
  } catch (e) {
    // 試しは補助。失敗しても採点の結果は変えず、節を出さない。黙って捨てずに記録側へ渡す
    onError?.(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  }
  return graded;
}
