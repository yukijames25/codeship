import { describe, expect, it } from "vitest";
import { loadAllPhases, type PhaseId } from "@/lib/content/phase";
import { parseTaskTable } from "@/lib/development-today";
import { emptyValues, fieldsToBody, isListItem, parseTemplate, type FormValues } from "@/lib/phases/structured";

const phases = loadAllPhases();
function setup(id: PhaseId) {
  const template = phases.find((p) => p.id === id)!.template;
  const shape = parseTemplate(template);
  return { template, shape, empty: emptyValues(shape) };
}
function build(id: PhaseId, patch: FormValues): string {
  const { shape, empty } = setup(id);
  return fieldsToBody(shape, { ...empty, ...patch });
}

describe("emptyValues と fieldsToBody", () => {
  it("企画: 空の値は設計書 §5 の例と 1 字も同じ", () => {
    const { shape, empty } = setup("plan");
    expect(fieldsToBody(shape, empty)).toBe(
      [
        "# 企画",
        "",
        "## 困りごと（一文で）",
        "",
        "## 作るアプリ",
        "- 入力するもの:",
        "- 一覧にするもの:",
        "- 保存するもの:",
        "",
        "## 作る範囲",
        "",
        "### 最初に作るもの",
        "",
        "### 今回は作らないもの",
        "",
        "## 使う場所",
        "",
        "## 職場の許可と名前の守り方",
        "",
      ].join("\n"),
    );
  });

  it("タスク分解: 空の値を組み立てるとひな形の文字列そのもの", () => {
    const { shape, empty, template } = setup("tasks");
    // 読みこんだひな形は前後の空白を取ってある（phase.ts の zod の trim）。組み立ては最後に改行 1 つを付ける
    expect(fieldsToBody(shape, empty)).toBe(`${template}\n`);
  });

  it("要件定義・設計・振り返り: 空の値の組み立て", () => {
    const req = setup("requirements");
    expect(fieldsToBody(req.shape, req.empty)).toBe(
      "# 要件定義\n\n## 使う人\n\n## 使う人ごとにできること\n\n## 機能\n\n### 必須\n\n### できれば\n\n## 画面（全部で ○ 画面）\n",
    );
    const design = setup("design");
    expect(fieldsToBody(design.shape, design.empty)).toBe(
      "# 設計\n\n## 画面の下書き\n\n## 画面の移り方\n\n## データ\n\n## 構成\n\n### 試作（codeship の中）\n\n### 本番化（Supabase で共有）\n",
    );
    const retro = setup("retro");
    expect(fieldsToBody(retro.shape, retro.empty)).toBe(
      [
        "# 振り返り",
        "",
        "## 作ったもの／作らなかったもの",
        "作ったもの:",
        "",
        "作らなかったもの（と、その理由）:",
        "",
        "## つまずきと乗り越え方",
        "- 何が起きた？:",
        "- 何を試した？:",
        "- どう乗り越えた？:",
        "",
        "## AI の使い方（codeship の外の AI も）",
        "",
        "## アプリの構成（自分の言葉で）",
        "",
      ].join("\n"),
    );
  });

  it("文は見出しのすぐ下、項目はまとめて、かたまりの間は空行 1 つ", () => {
    const body = build("plan", { "s1.p0": "スマホで希望を出すアプリ", "s1.p1": "希望の日" });
    expect(body).toContain(
      "## 作るアプリ\nスマホで希望を出すアプリ\n\n- 入力するもの: 希望の日\n- 一覧にするもの:\n- 保存するもの:\n",
    );
  });

  it("項目: 1行ならこれまでどおり「- 名前: 行」", () => {
    expect(build("plan", { "s1.p1": "希望の日" })).toContain("\n- 入力するもの: 希望の日\n");
    expect(build("plan", { "s1.p1": "  希望の日" })).toContain("\n- 入力するもの: 希望の日\n");
  });

  it("項目: 2行以上なら、行ごとに入れ子の箇条書き（中の空行は落とす）", () => {
    expect(build("design", { "s2.r": [{ name: "希望", values: { p0: "日付\n時間", p1: "" } }] })).toContain(
      "### 希望\n- 項目:\n  - 日付\n  - 時間\n- 例:\n",
    );
    expect(build("plan", { "s1.p1": "A\n\nB" })).toContain("- 入力するもの:\n  - A\n  - B\n");
  });

  it("文で書く項目（振り返りの「何が起きた？」など）は、2行でも 1 つの箇条書きの続きのまま", () => {
    expect(build("retro", { "s1.p0": "ボタンが動かなかった\nコンソールに赤い文が出た" })).toContain(
      "- 何が起きた？: ボタンが動かなかった\n  コンソールに赤い文が出た\n- 何を試した？:\n",
    );
    // 1 行目が箇条書きなら、名前の行を分けて、全部を字下げして並べる（前と同じ）
    expect(build("retro", { "s1.p1": "- 再読み込み\n- 調べた" })).toContain("- 何を試した？:\n  - 再読み込み\n  - 調べた\n");
  });

  it("「1 行に 1 つ」の項目は、設計の 項目・例 と企画の 入力するもの・一覧にするもの・保存するもの だけ", () => {
    const items = phases.flatMap((p) => {
      const shape = parseTemplate(p.template);
      const all = [shape.root, ...shape.sections, ...shape.sections.flatMap((s) => s.subsections)].flatMap((c) => c.parts);
      const repeat = shape.sections.flatMap((s) => s.repeat?.parts ?? []);
      return [...all, ...repeat].flatMap((part) => (part.kind === "item" ? [`${p.id}:${part.label}:${isListItem(part.label)}`] : []));
    });
    expect(items.sort()).toEqual(
      [
        "design:項目:true",
        "design:例:true",
        "plan:入力するもの:true",
        "plan:一覧にするもの:true",
        "plan:保存するもの:true",
        "retro:何が起きた？:false",
        "retro:何を試した？:false",
        "retro:どう乗り越えた？:false",
      ].sort(),
    );
  });

  it("項目: 行の頭の「- 」は1つ取る・番号と字下げの行はそのまま", () => {
    expect(build("plan", { "s1.p1": "- 日付" })).toContain("\n- 入力するもの: 日付\n");
    expect(build("plan", { "s1.p1": "* 日付\n+ 時間\n- - 名前" })).toContain(
      "- 入力するもの:\n  - 日付\n  - 時間\n  - - 名前\n",
    );
    expect(build("plan", { "s1.p1": "日付\n  入れ子\n1. 一つ目\n2. 二つ目" })).toContain(
      "- 入力するもの:\n  - 日付\n    入れ子\n  1. 一つ目\n  2. 二つ目\n",
    );
  });

  it("一覧は 1 行に 1 つ、記号を付け、打った記号は 1 つだけ取る", () => {
    expect(build("plan", { "s2.u0.p0": "希望の入力\n- 一覧\n\n  入れ子" })).toContain(
      "### 最初に作るもの\n- 希望の入力\n- 一覧\n  入れ子\n",
    );
  });

  it("番号付きの一覧は 1. から振り直す", () => {
    expect(build("requirements", { "s3.p0": "3. ログイン\n入力" })).toContain("1. ログイン\n2. 入力\n");
  });

  it("見出しの ○ は値で埋め、空なら ○ のまま", () => {
    expect(build("requirements", { "s3.h": ["3"] })).toContain("## 画面（全部で 3 画面）");
    expect(build("requirements", { "s3.h": [""] })).toContain("## 画面（全部で ○ 画面）");
  });

  it("増やせるまとまり: 名前が空ならひな形の形、すべて空なら出さない", () => {
    const body = build("design", {
      "s0.r": [
        { name: "", values: { p0: "見出し" } },
        { name: "", values: { p0: "" } },
        { name: "一覧画面", values: { p0: "" } },
      ],
    });
    expect(body).toContain("### （画面1の名前）\n- 見出し");
    expect(body).toContain("### 一覧画面");
    expect(body).not.toContain("（画面2の名前）");
  });

  it("文の行の頭の # は \\# にする", () => {
    const body = build("plan", { "s0.p0": "# メモ\n## メモ2\n#タグ" });
    expect(body).toContain("\\# メモ\n\\## メモ2\n#タグ");
    expect(body).not.toMatch(/^#{1,6} メモ/m);
  });

  it("一覧・項目の # は逃がさない", () => {
    expect(build("plan", { "s2.u0.p0": "# メモ" })).toContain("\n- # メモ\n");
    expect(build("plan", { "s1.p1": "A\n# B" })).toContain("- 入力するもの:\n  - A\n  - # B\n");
  });

  it("項目の値の 1 行目が箇条書きなら、名前の行を分けて全部を字下げする", () => {
    expect(build("plan", { "s1.p1": "- 日付\n- 名前" })).toContain("- 入力するもの:\n  - 日付\n  - 名前\n");
    expect(build("plan", { "s1.p1": "1. 日付" })).toContain("- 入力するもの:\n  1. 日付\n");
  });

  it("項目の値の前後の空行を落とす", () => {
    expect(build("plan", { "s1.p1": "\nA\n" })).toContain("- 入力するもの: A\n");
  });

  it("表のセルの | と ｜ は \\| にし、今日やることの表として読める", () => {
    const { empty } = setup("tasks");
    const rows = (empty["root.p2"] as string[][]).map((r) => [...r]);
    rows[0] = ["1日目", "試作: A|B｜C", "分かる"];
    const body = build("tasks", { "root.p2": rows });
    expect(body).toContain("| 1日目 | 試作: A\\|B\\|C | 分かる |");
    expect(parseTaskTable(body)?.[0]).toEqual({ day: 1, todo: "試作: A|B|C", done: "分かる" });
  });

  it("書き込む所は値で埋める", () => {
    expect(build("tasks", { "root.p0": ["14", "8", "5"] })).toContain("残り日数: 14 日（試作 8 日 + 本番化 5 日）");
  });
});
