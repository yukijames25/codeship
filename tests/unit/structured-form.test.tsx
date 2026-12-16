import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  removeEntryWithConfirm,
  removeRowWithConfirm,
  StructuredForm,
} from "@/app/development/[phase]/structured-form";
import { loadAllPhases, type PhaseId } from "@/lib/content/phase";
import { emptyValues, parseTemplate, type FormValues } from "@/lib/phases/structured";
import { setValue } from "@/lib/phases/structured-values";

const phases = loadAllPhases();
function shapeOf(id: PhaseId) {
  return parseTemplate(phases.find((p) => p.id === id)!.template);
}
function render(id: PhaseId, patch: (v: FormValues) => FormValues = (v) => v) {
  const shape = shapeOf(id);
  return renderToStaticMarkup(<StructuredForm shape={shape} values={patch(emptyValues(shape))} onChange={() => {}} />);
}

/** <label for="X">名前</label> の X（名前で探す） */
function labelFor(html: string, name: string): string[] {
  return [...html.matchAll(/<label[^>]*for="([^"]+)"[^>]*>([^<]*)<\/label>/g)].filter((m) => m[2] === name).map((m) => m[1]);
}
function tagWithId(html: string, id: string): string | null {
  const m = html.match(new RegExp(`<(textarea|input)[^>]*id="${id.replace(/[^\w-]/g, "\\$&")}"[^>]*>`));
  return m ? m[0] : null;
}
function textById(html: string, id: string): string | null {
  const m = html.match(new RegExp(`id="${id.replace(/[^\w-]/g, "\\$&")}"[^>]*>([^<]*)<`));
  return m ? m[1] : null;
}
function count(html: string, s: string): number {
  return html.split(s).length - 1;
}

describe("StructuredForm", () => {
  it("企画: 見出しごとに本物の label があり、for が textarea の id と同じ", () => {
    const html = render("plan");
    for (const name of ["困りごと（一文で）", "入力するもの", "最初に作るもの"]) {
      const ids = labelFor(html, name);
      expect(ids, name).toHaveLength(1);
      expect(tagWithId(html, ids[0]), name).toMatch(/^<textarea/);
    }
  });

  it("（）の文は説明と placeholder に出し、aria-describedby で結ぶ", () => {
    const html = render("plan");
    const [id] = labelFor(html, "困りごと（一文で）");
    const tag = tagWithId(html, id)!;
    expect(tag).toContain('placeholder="誰が、どんなことで困っているか"');
    const describedBy = tag.match(/aria-describedby="([^"]+)"/)![1];
    expect(textById(html, describedBy)).toBe("誰が、どんなことで困っているか");
    // 本文の値（textarea の中身）には入っていない
    expect(html).toMatch(new RegExp(`id="${id.replace(/[^\w-]/g, "\\$&")}"[^>]*></textarea>`));
  });

  it("欄が 2 つ以上の節は fieldset と legend", () => {
    expect(render("plan")).toMatch(/<fieldset[^>]*><legend[^>]*>作るアプリ<\/legend>/);
  });

  it("一覧の欄の説明", () => {
    expect(render("plan")).toContain("1行に1つ書きます。行の頭の「-」は要りません");
    expect(render("requirements")).toContain("番号は自動でつきます");
    expect(render("design")).toContain("例の形: （画面）→（ボタンやリンク）→（画面）");
  });

  it("項目の欄に「いくつかあるときは、1行に1つ書きます。…」の説明を aria-describedby で結ぶ", () => {
    const help = "いくつかあるときは、1行に1つ書きます。行の頭の「-」は要りません";
    for (const [phase, name] of [["plan", "入力するもの"], ["design", "項目"], ["design", "例"]] as const) {
      const html = render(phase);
      const [id] = labelFor(html, name);
      const describedBy = tagWithId(html, id)!.match(/aria-describedby="([^"]+)"/)?.[1];
      expect(describedBy, `${phase} ${name}`).toBeDefined();
      expect(textById(html, describedBy!)).toBe(help);
    }
  });

  it("文で書く項目（振り返りの「何が起きた？」など）には、「1行に1つ」の説明を出さない", () => {
    const html = render("retro");
    expect(html).not.toContain("いくつかあるときは");
    const [id] = labelFor(html, "何が起きた？");
    expect(tagWithId(html, id)).not.toContain("aria-describedby");
  });

  it("設計: まとまりごとに名前の欄と「消す」、節に「＋ もう1つ足す」", () => {
    const html = render("design");
    expect(labelFor(html, "画面の名前")).toHaveLength(2);
    expect(html).toMatch(/<button type="button"[^>]*aria-label="画面の下書きに、もう1つ足す"[^>]*>＋ もう1つ足す<\/button>/);
    expect(html).toContain('aria-label="消す（画面の名前 1）"');
  });

  it("タスク分解: 書き込む所は aria-label、表は行ごとに 3 つのラベル付きの入力欄", () => {
    const html = render("tasks");
    expect(html).toContain('aria-label="残り日数（日）"');
    expect(html).toContain('aria-label="試作（日）"');
    expect(html).toContain('aria-label="本番化（日）"');
    for (const name of ["日", "やること", "できたと分かること"]) expect(labelFor(html, name), name).toHaveLength(4);
    expect(html).toContain("＋ 行を足す");
    expect(count(html, ">この行を消す</button>")).toBe(4);
    expect(html).toContain('aria-label="この行を消す（1日目）"');
    const todoId = labelFor(html, "やること")[0];
    const describedBy = tagWithId(html, todoId)!.match(/aria-describedby="([^"]+)"/)![1];
    expect(textById(html, describedBy)).toBe("やることの頭に「試作:」か「本番化:」を書きます。");
    expect(tagWithId(html, labelFor(html, "日")[0])).toContain('value="1日目"');
  });

  it("タスク分解: 書き込む所は1つずつ「前の語・欄・後の語」の行に並び、aria-label は今のまま", () => {
    const html = render("tasks");
    const row = (before: string, label: string) =>
      new RegExp(`<div class="[^"]*"><span[^>]*>${before}</span><input[^>]*aria-label="${label}"[^>]*/><span>日</span></div>`);
    expect(html).toMatch(row("残り日数", "残り日数（日）"));
    expect(html).toMatch(row("試作", "試作（日）"));
    expect(html).toMatch(row("本番化", "本番化（日）"));
    // 3 つの欄の左端がそろうよう、前の語は同じ最小幅にする
    expect(html).toContain('<span class="inline-block min-w-[4em]">残り日数</span>');
    expect(html).toContain('<span class="inline-block min-w-[4em]">試作</span>');
    // 文の途中に欄を挟んだ形（「日（試作」など）は出さない
    expect(html).not.toContain("日（試作");
    expect(html).not.toContain("日 + 本番化");
  });

  it("要件定義: 見出しの書き込む所は、節の名前「画面」の下に「全部で [ ] 画面」", () => {
    const html = render("requirements");
    expect(html).toMatch(/<legend[^>]*>画面<\/legend><div[^>]*><div class="[^"]*"><span>全部で<\/span><input[^>]*\/><span>画面<\/span><\/div>/);
  });

  it("タスク分解: 3つの数が入ると、合計と残り日数の比べを欄の下に出す", () => {
    // 1 字打つたびに読み上げないよう aria-live にはせず、3 つの欄の説明（aria-describedby）として結ぶ
    const note = /<p id="([^"]+)" class="meta">([^<]*)<\/p>/;
    expect(render("tasks").match(note)?.[2]).toBe("");
    const html = render("tasks", (v) => setValue(v, "root.p0", ["50", "30", "15"]));
    const m = html.match(note)!;
    expect(m[2]).toBe("試作と本番化で、合わせて 45 日です。残り日数より 5 日少ないので、5 日は予備になります");
    expect(html).not.toContain("aria-live");
    expect(count(html, `aria-describedby="${m[1]}"`)).toBe(3);
    // 書き込む所の下（表より前）
    expect(html.indexOf("合わせて 45 日")).toBeLessThan(html.indexOf("＋ 行を足す"));
    // 要件定義の画面の数には出さない
    expect(render("requirements", (v) => setValue(v, "s3.h", ["3"]))).not.toContain("合わせて");
  });

  it("要件定義: 見出しの書き込む所の aria-label は「全部で（画面）」", () => {
    expect(render("requirements")).toContain('aria-label="全部で（画面）"');
  });

  it("振り返り: ラベル付きの一覧のラベルは「作ったもの」と「作らなかったもの（と、その理由）」", () => {
    const html = render("retro");
    expect(labelFor(html, "作ったもの")).toHaveLength(1);
    expect(labelFor(html, "作らなかったもの（と、その理由）")).toHaveLength(1);
  });

  it("作るアプリの最初の欄は（）の文がラベルで、同じ文を説明・placeholder に重ねない", () => {
    const html = render("plan");
    expect(count(html, "どんなアプリで、困りごとを楽にするか")).toBe(1);
    expect(labelFor(html, "どんなアプリで、困りごとを楽にするか")).toHaveLength(1);
  });

  it("ラベルは欄の上（横に並べない）", () => {
    for (const id of ["plan", "requirements", "design", "tasks", "retro"] as const) {
      const html = render(id);
      expect(html).not.toContain("flex-row");
      expect(html).not.toContain("grid-cols-");
    }
  });

  it("表の行を消すときの確かめ", () => {
    const shape = shapeOf("tasks");
    const values = emptyValues(shape);
    const written = { ...values, "root.p2": [["1日目", "試作: 画面", ""], ...(values["root.p2"] as string[][]).slice(1)] };
    const confirm = vi.fn(() => false);
    expect(removeRowWithConfirm(written, "root.p2", 0, confirm)).toBeNull();
    expect(confirm).toHaveBeenCalledWith("この欄に書いた文も消えます。消しますか？");

    const quiet = vi.fn(() => false);
    const removed = removeRowWithConfirm(values, "root.p2", 0, quiet);
    expect(quiet).not.toHaveBeenCalled();
    expect((removed!["root.p2"] as string[][]).map((r) => r[0])).toEqual(["2日目", "3日目", "4日目"]);

    const yes = vi.fn(() => true);
    expect((removeRowWithConfirm(written, "root.p2", 0, yes)!["root.p2"] as string[][])).toHaveLength(3);
  });

  it("まとまりを消すときの確かめ", () => {
    const shape = shapeOf("design");
    const values = emptyValues(shape);
    const quiet = vi.fn(() => false);
    expect(removeEntryWithConfirm(values, "s0.r", 0, quiet)).not.toBeNull();
    expect(quiet).not.toHaveBeenCalled();
    const written = { ...values, "s0.r": [{ name: "一覧画面", values: { p0: "" } }] };
    expect(removeEntryWithConfirm(written, "s0.r", 0, quiet)).toBeNull();
    expect(quiet).toHaveBeenCalledTimes(1);
  });

  it("まとまりと表の行の legend は、長い1語でも折り返す", () => {
    for (const id of ["plan", "requirements", "design", "tasks", "retro"] as const) {
      const legends = [...render(id).matchAll(/<legend class="([^"]*)"/g)].map((m) => m[1]);
      for (const cls of legends) {
        expect(cls, id).toContain("[overflow-wrap:anywhere]");
        expect(cls, id).toContain("max-w-full");
      }
    }
    // 表の行（タスク分解）・まとまり（設計）・節（企画）の legend がある
    expect(render("tasks")).toMatch(/<legend class="[^"]*">1日目<\/legend>/);
    expect(render("design")).toMatch(/<legend class="[^"]*">画面の名前 1<\/legend>/);
    expect(render("plan")).toMatch(/<legend class="[^"]*">作るアプリ<\/legend>/);
  });

  it("値は欄の中に出る", () => {
    const html = render("plan", (v) => setValue(v, "s0.p0", "店長が困っている"));
    expect(html).toMatch(/<textarea[^>]*>店長が困っている<\/textarea>/);
  });
});
