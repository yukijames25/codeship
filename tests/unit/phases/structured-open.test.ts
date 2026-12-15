import { describe, expect, it } from "vitest";
import { loadAllPhases, loadPhaseEvals, PHASE_IDS, type PhaseId } from "@/lib/content/phase";
import {
  bodyToFields,
  emptyValues,
  fieldsToBody,
  learnerText,
  parseTemplate,
  type FormValues,
  type OpenResult,
  type RepeatEntry,
  type TemplateShape,
} from "@/lib/phases/structured";

const phases = loadAllPhases();
const evals = loadPhaseEvals();

function setup(id: PhaseId) {
  const template = phases.find((p) => p.id === id)!.template;
  return { template, shape: parseTemplate(template) };
}

function expectRoundTrip(shape: TemplateShape, body: string) {
  const opened = bodyToFields(shape, body);
  if (!opened.ok) throw new Error(opened.reason);
  const rebuilt = fieldsToBody(shape, opened.values);
  expect(learnerText(shape, rebuilt)).toEqual(learnerText(shape, body));
  const again = bodyToFields(shape, rebuilt);
  expect(again.ok).toBe(true);
  if (again.ok) expect(fieldsToBody(shape, again.values)).toBe(rebuilt);
}

function open(id: PhaseId, body: string): OpenResult {
  return bodyToFields(setup(id).shape, body);
}

function valuesOf(r: OpenResult): FormValues {
  if (!r.ok) throw new Error(r.reason);
  return r.values;
}

/** 欄の鍵を混ぜた、改行入りの文（# で始まる行・- で始まる行も混ぜる） */
function richText(key: string): string {
  return `${key}の文\n# 見出しのような行\n- 記号つきの行\n続きの行`;
}

function fullValues(shape: TemplateShape): FormValues {
  const values: FormValues = {};
  for (const [key, v] of Object.entries(emptyValues(shape))) {
    if (typeof v === "string") values[key] = richText(key);
    else if (key.endsWith(".h") || (Array.isArray(v) && v.every((x) => typeof x === "string"))) {
      values[key] = (v as string[]).map((_, i) => String(i + 3));
    } else if (key.endsWith(".r")) {
      const entries = v as RepeatEntry[];
      values[key] = [1, 2, 3].map((n) => ({
        name: `名前${n}`,
        values: Object.fromEntries(Object.keys(entries[0].values).map((k) => [k, richText(`${key}.${n}.${k}`)])),
      }));
    } else {
      values[key] = [1, 2, 3, 4, 5].map((n) => [`${n}日目`, `試作: a|b｜c ${n}`, `分かる ${n}`]);
    }
  }
  return values;
}

/** 決まった種の小さな乱数（Math.random は使わない） */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mangle(body: string, rand: () => number): string {
  const lines = body.split("\n");
  const pick = () => Math.floor(rand() * lines.length);
  const times = 1 + Math.floor(rand() * 4);
  for (let t = 0; t < times && lines.length > 0; t++) {
    const op = Math.floor(rand() * 6);
    const i = pick();
    if (op === 0) lines.splice(i, 1);
    else if (op === 1) {
      const j = pick();
      [lines[i], lines[j]] = [lines[j], lines[i]];
    } else if (op === 2) lines[i] = `  ${lines[i]}`;
    else if (op === 3) lines[i] = `- ${lines[i]}`;
    else if (op === 4) {
      const headings = lines.map((l, k) => (l.startsWith("## ") ? k : -1)).filter((k) => k >= 0);
      if (headings.length > 0) lines[headings[Math.floor(rand() * headings.length)]] = `## 書きかえた見出し${t}`;
    } else lines.splice(i, 0, "");
  }
  return lines.join("\n");
}

/** 設計の決まりから読んだ、分けられない評価の例（ここに無い例は ok） */
const NOT_SPLITTABLE: Record<PhaseId, Record<string, string>> = {
  plan: { "shift-all-vague": "いちばん上の見出しのすぐ下" },
  requirements: {
    "shift-no-priority": "「機能」の中に",
    "shift-no-roles": "「使う人ごとにできること」の中に",
    "shift-all-bad": "いちばん上の見出しのすぐ下",
  },
  design: Object.fromEntries(
    evals.design.map((e) => [e.id, "「## 画面ごとにあるもの」は、ひな形にない見出しです"]),
  ),
  tasks: {
    "shift-no-production": "いちばん上の見出しのすぐ下",
    "shift-production-first": "いちばん上の見出しのすぐ下",
    // 「残り日数: 未設定（試作 …」は「未設定」のあとの「日」が無く、書き込む所の形に合わない
    "expense-good": "いちばん上の見出しのすぐ下",
  },
  retro: {
    "shift-stumble-no-resolution": "「つまずきと乗り越え方」の中に",
    "shift-thin": "いちばん上の見出しのすぐ下",
  },
};

describe.each(PHASE_IDS)("bodyToFields（%s）", (id) => {
  const { template, shape } = setup(id);

  it(`${id}: ひな形そのものは分けられ、どの欄も空`, () => {
    const opened = bodyToFields(shape, template);
    expect(opened.ok).toBe(true);
    expect(fieldsToBody(shape, valuesOf(opened))).toBe(fieldsToBody(shape, emptyValues(shape)));
    expectRoundTrip(shape, template);
  });

  it(`${id}: 空の値の組み立ても往復で変わらない`, () => {
    expectRoundTrip(shape, fieldsToBody(shape, emptyValues(shape)));
  });

  it(`${id}: すべての欄に文を入れた値も往復で変わらない`, () => {
    const built = fieldsToBody(shape, fullValues(shape));
    expectRoundTrip(shape, built);
    expect(fieldsToBody(shape, valuesOf(bodyToFields(shape, built)))).toBe(built);
  });

  it(`${id}: 評価の問題集の例はどれも、分けられれば往復で変わらず、分けられなければ理由を返す`, () => {
    for (const ex of evals[id]) {
      const r = bodyToFields(shape, ex.body);
      const expected = NOT_SPLITTABLE[id][ex.id];
      if (expected) {
        expect(r.ok, ex.id).toBe(false);
        if (!r.ok) expect(r.reason, ex.id).toContain(expected);
      } else {
        expect(r.ok ? "ok" : r.reason, ex.id).toBe("ok");
        expectRoundTrip(shape, ex.body);
      }
    }
  });

  it(`${id}: previous（前のフェーズの本文）も、前のフェーズの形で同じ確かめ`, () => {
    const prevId = PHASE_IDS[PHASE_IDS.indexOf(id) - 1];
    if (!prevId) return;
    const prevShape = setup(prevId).shape;
    for (const ex of evals[id]) {
      if (!ex.previous) continue;
      const r = bodyToFields(prevShape, ex.previous);
      if (r.ok) expectRoundTrip(prevShape, ex.previous);
      else expect(r.reason).not.toBe("");
    }
  });

  it(`${id}: 崩した本文でも文を失わない（決まった種の乱数で 200 通り）`, () => {
    const rand = seeded(PHASE_IDS.indexOf(id) + 1);
    const bases = [template, ...evals[id].map((e) => e.body)];
    for (let n = 0; n < 200; n++) {
      const body = mangle(bases[n % bases.length], rand);
      const r = bodyToFields(shape, body);
      if (r.ok) expectRoundTrip(shape, body);
      else expect(r.reason).not.toBe("");
    }
  });
});

describe("崩れた本文（企画）", () => {
  it("ひな形にない ## は R1", () => {
    expect(open("plan", "# 企画\n\n## メモ\nあ\n")).toEqual({ ok: false, reason: "「## メモ」は、ひな形にない見出しです" });
  });
  it("同じ ## が 2 回は R2", () => {
    expect(open("plan", "## 使う場所\nあ\n## 使う場所\nい\n")).toEqual({ ok: false, reason: "「## 使う場所」が2回あります" });
  });
  it("## の順番が逆は R3", () => {
    expect(open("plan", "## 使う場所\nあ\n## 困りごと（一文で）\nい\n")).toEqual({
      ok: false,
      reason: "見出しの順番が、ひな形とちがいます",
    });
  });
  it("### がひな形に無いは R4", () => {
    expect(open("plan", "## 作る範囲\n### あとで\n")).toEqual({ ok: false, reason: "「### あとで」は、ひな形にない見出しです" });
  });
  it("#### は R5", () => {
    expect(open("plan", "## 使う場所\n#### 小見出し\n")).toEqual({
      ok: false,
      reason: "「####」のような小さい見出しは、項目ごとの形では使えません",
    });
  });
  it("# の題が違うは R6", () => {
    expect(open("plan", "# きかく\n\n## 使う場所\nあ\n")).toEqual({
      ok: false,
      reason: "いちばん上の見出しが「# 企画」ではありません",
    });
  });
  it("項目のあとのふつうの文は R7", () => {
    const r = open("plan", "## 作るアプリ\n- 入力するもの: a\nメモ");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toContain("「作るアプリ」");
      expect(r.reason).toContain("メモ");
    }
  });
  it("同じ項目が 2 回は R10", () => {
    expect(open("plan", "## 作るアプリ\n- 入力するもの: a\n- 入力するもの: b\n")).toEqual({
      ok: false,
      reason: "「- 入力するもの:」が2回あります",
    });
  });
  it("（）の行を消さずに下に書いた文は、（）の行だけ落として分ける", () => {
    const v = valuesOf(open("plan", "## 困りごと（一文で）\n（誰が、どんなことで困っているか）\n店長が困っている\n"));
    expect(v["s0.p0"]).toBe("店長が困っている");
  });
  it("ほかの欄の（）の行を書き写した文は、欄に残り、往復で消えない", () => {
    const { shape } = setup("plan");
    const hint = "（自分だけで使う / 職場のみんなで使う）";
    const v = valuesOf(open("plan", `## 困りごと（一文で）\n${hint}\n`));
    expect(v["s0.p0"]).toBe(hint);
    const rebuilt = fieldsToBody(shape, v);
    expect(valuesOf(bodyToFields(shape, rebuilt))["s0.p0"]).toBe(hint);
  });
  it("ほかの欄の一覧の例を書き写した文も、欄に残る", () => {
    const { shape } = setup("design");
    const part = shape.sections.find((s) => s.heading === "構成")!.subsections[0].parts[0];
    if (!("key" in part)) throw new Error("構成の試作の欄がありません");
    const example = "- （画面）→（ボタンやリンク）→（画面）";
    const rebuilt = fieldsToBody(shape, { ...emptyValues(shape), [part.key]: example });
    expect(rebuilt).toContain(`### 試作（codeship の中）\n${example}\n`);
    expect(valuesOf(bodyToFields(shape, rebuilt))[part.key]).toBe(example);
  });
  it("項目に箇条書きで書いた値は、組み立て直しても往復で変わらない（欄には打った行だけが戻る）", () => {
    const { shape } = setup("plan");
    const rebuilt = fieldsToBody(shape, { ...emptyValues(shape), "s1.p1": "- 日付\n- 名前" });
    expect(valuesOf(bodyToFields(shape, rebuilt))["s1.p1"]).toBe("日付\n名前");
    expectRoundTrip(shape, rebuilt);
  });
  it("項目: 入れ子の箇条書きで組み立てた本文を開くと、欄には打った行だけが戻る", () => {
    const { shape } = setup("design");
    const body = "## データ\n### 希望\n- 項目:\n  - 日付\n  - 時間\n- 例: 1/10\n";
    const entry = (valuesOf(bodyToFields(shape, body))["s2.r"] as RepeatEntry[])[0];
    expect(entry.values.p0).toBe("日付\n時間");
    expectRoundTrip(shape, body);
    // 組み立て → 開く → 組み立て で 1 字も変わらない
    const built = fieldsToBody(shape, { ...emptyValues(shape), "s2.r": [{ name: "希望", values: { p0: "日付\n時間", p1: "" } }] });
    expect(fieldsToBody(shape, valuesOf(bodyToFields(shape, built)))).toBe(built);
  });
  it("項目: 前の形（続きの行）の本文もそのまま開け、学習者の文は変わらない", () => {
    const { shape } = setup("design");
    const body = "## データ\n### 希望\n- 項目: 日付\n  時間\n- 例: 1/10\n";
    const opened = valuesOf(bodyToFields(shape, body));
    expect((opened["s2.r"] as RepeatEntry[])[0].values.p0).toBe("日付\n時間");
    expect(learnerText(shape, fieldsToBody(shape, opened))).toEqual(learnerText(shape, body));
  });
  it("項目: 番号と字下げの続きの行は、そのまま欄に戻る", () => {
    const { shape } = setup("plan");
    const value = "日付\n  入れ子\n1. 一つ目";
    const built = fieldsToBody(shape, { ...emptyValues(shape), "s1.p1": value });
    expect(valuesOf(bodyToFields(shape, built))["s1.p1"]).toBe(value);
  });
  it("項目: 記号を重ねて打った行も、開いて組み立て直すと同じ本文に戻る", () => {
    const { shape } = setup("plan");
    for (const value of ["- - 名前", "- 1. 日付", "A\n- - 名前\n- 1. 日付", "1. 日付", "* 日付\n+ 時間"]) {
      const built = fieldsToBody(shape, { ...emptyValues(shape), "s1.p1": value });
      const opened = bodyToFields(shape, built);
      expect(opened.ok, value).toBe(true);
      expect(fieldsToBody(shape, valuesOf(opened)), value).toBe(built);
      expectRoundTrip(shape, built);
    }
  });
  it("文で書く項目（振り返り）は、続きの行の「- 」を取らずに欄へ戻し、往復で変わらない", () => {
    const { shape } = setup("retro");
    for (const value of ["ボタンが動かなかった\nコンソールに赤い文", "A\n- 箇条書きで書いた", "- 再読み込み\n- 調べた"]) {
      const built = fieldsToBody(shape, { ...emptyValues(shape), "s1.p0": value });
      const opened = valuesOf(bodyToFields(shape, built));
      expect(opened["s1.p0"], value).toBe(value);
      expect(fieldsToBody(shape, opened), value).toBe(built);
      expectRoundTrip(shape, built);
    }
  });
  it("見出しの（…）を消した見出しも当たる", () => {
    expect(valuesOf(open("plan", "## 困りごと\nあ\n"))["s0.p0"]).toBe("あ");
  });
  it("# の見出しが無くてもよい", () => {
    expect(open("plan", "## 使う場所\n自分だけ\n").ok).toBe(true);
  });
  it("文の中の空行は残る", () => {
    expect(valuesOf(open("plan", "## 使う場所\nA\n\nB\n"))["s3.p0"]).toBe("A\n\nB");
  });
  it("項目の続きの行（空白で始まる）は項目に入る", () => {
    expect(valuesOf(open("plan", "## 作るアプリ\n- 入力するもの: A\n  B\n"))["s1.p1"]).toBe("A\nB");
  });
  it("項目の次の行に字下げした一覧も項目に入り、往復で変わらない", () => {
    const body = "## 作るアプリ\n- 入力するもの:\n  - 希望の日\n";
    expect(open("plan", body).ok).toBe(true);
    expectRoundTrip(setup("plan").shape, body);
  });
  it("項目の次の行に字下げせずに書いた値は R7", () => {
    expect(open("plan", "## 作るアプリ\n- 入力するもの:\n希望の日\n").ok).toBe(false);
  });
  it("題のすぐ下の文は R7（いちばん上の見出しのすぐ下）", () => {
    expect(open("plan", "# 企画\n\nアプリを作る\n")).toEqual({
      ok: false,
      reason: "いちばん上の見出しのすぐ下に、どの欄にも入らない文があります（「アプリを作る」）",
    });
  });
  it("インデントした ## は見出しにしない", () => {
    const v = valuesOf(open("plan", "## 使う場所\n  ## メモ\n"));
    expect(v["s3.p0"]).toContain("  ## メモ");
  });
  it("\\r\\n の本文も読める", () => {
    const v = valuesOf(open("plan", "# 企画\r\n\r\n## 使う場所\r\nA\r\nB\r\n"));
    expect(v["s3.p0"]).toBe("A\nB");
  });
  it("文の行の頭の \\# は # に戻して欄に入れ、組み立てるとまた \\# になる", () => {
    const body = "## 使う場所\n\\# メモ\n";
    expect(valuesOf(open("plan", body))["s3.p0"]).toBe("# メモ");
    expectRoundTrip(setup("plan").shape, body);
  });
});

describe("崩れた本文（要件定義・設計・振り返り）", () => {
  it("要件定義: ### の名前がまとめの名前、（使う人3）は名前が空、すべて空のまとまりは落としてひな形の数まで足す", () => {
    const v = valuesOf(
      open("requirements", "## 使う人ごとにできること\n### スタッフ\n- 入力\n\n### （使う人3）\n- 見る\n\n### （使う人4）\n-\n"),
    );
    expect(v["s1.r"]).toEqual([
      { name: "スタッフ", values: { p0: "入力" } },
      { name: "", values: { p0: "見る" } },
    ]);
    const one = valuesOf(open("requirements", "## 使う人ごとにできること\n### 店長\n- 見る\n"));
    expect(one["s1.r"]).toEqual([
      { name: "店長", values: { p0: "見る" } },
      { name: "", values: { p0: "" } },
    ]);
  });
  it("設計: データの項目と例がまとめごとに入る", () => {
    const v = valuesOf(open("design", "## データ\n### 希望\n- 項目: 日付, 時間\n- 例: 1/10\n"));
    expect((v["s2.r"] as RepeatEntry[])[0]).toEqual({ name: "希望", values: { p0: "日付, 時間", p1: "1/10" } });
  });
  it("振り返り: 作ったもの: の後ろの文は一覧の 1 行目になる", () => {
    const v = valuesOf(open("retro", "## 作ったもの／作らなかったもの\n作ったもの: A\n- B\n"));
    expect(v["s0.p0"]).toBe("A\nB");
    expect(fieldsToBody(setup("retro").shape, v)).toContain("作ったもの:\n- A\n- B\n");
  });
  it("どの崩れた本文でも、ok でないときは本文を変えずに理由だけ返す", () => {
    const r = open("plan", "# 企画\n\n## メモ\nあ\n");
    expect(Object.keys(r).sort()).toEqual(["ok", "reason"]);
  });
});
