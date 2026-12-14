import { describe, expect, it } from "vitest";
import { loadAllPhases, loadPhaseEvals, type PhaseId } from "@/lib/content/phase";
import { learnerText, parseTemplate } from "@/lib/phases/structured";

const phases = loadAllPhases();
const evals = loadPhaseEvals();
function setup(id: PhaseId) {
  const template = phases.find((p) => p.id === id)!.template;
  return { template, shape: parseTemplate(template) };
}

describe("learnerText", () => {
  it("ひな形そのものからは何も取り出さない（タスク分解は表のはじめの行のセルだけ）", () => {
    for (const id of ["plan", "requirements", "design", "retro"] as const) {
      const { template, shape } = setup(id);
      expect(learnerText(shape, template), id).toEqual([]);
    }
    const tasks = setup("tasks");
    expect(learnerText(tasks.shape, tasks.template)).toEqual([
      "1日目",
      "試作:",
      "2日目",
      "試作:",
      "3日目",
      "試作:",
      "4日目",
      "本番化:",
    ]);
  });

  it("記号・項目の名前・ラベルを取り、文だけを順に返す", () => {
    const { shape } = setup("plan");
    const body = evals.plan.find((e) => e.id === "shift-good")!.body;
    expect(learnerText(shape, body).slice(0, 4)).toEqual([
      "バイト先のカフェで、シフトの希望を紙で集めていて、店長が毎週まとめるのに1時間かかっている。",
      "スタッフがスマホで希望の日を入れて、店長が一覧で見られるアプリ。",
      "希望の日付と時間",
      "全員の希望（日付ごと）",
    ]);
  });

  it("作ったもの: X は X を返し、作ったもの: と - X の 2 行でも同じ", () => {
    const { shape } = setup("retro");
    expect(learnerText(shape, "作ったもの: A")).toEqual(["A"]);
    expect(learnerText(shape, "作ったもの:\n- A")).toEqual(["A"]);
  });

  it("最後の（…）を取ったラベルも取る", () => {
    const { shape } = setup("retro");
    expect(learnerText(shape, "作らなかったもの: B")).toEqual(["B"]);
  });

  it("○ の見出し・行は中身だけ（○ は取らない）", () => {
    expect(learnerText(setup("requirements").shape, "## 画面（全部で 3 画面）")).toEqual(["3"]);
    expect(learnerText(setup("tasks").shape, "残り日数: 14 日（試作 ○ 日 + 本番化 ○ 日）")).toEqual(["14"]);
  });

  it("ひな形にない見出しは文として返す", () => {
    expect(learnerText(setup("plan").shape, "## メモ")).toEqual(["メモ"]);
    const design = setup("design").shape;
    expect(learnerText(design, "### 一覧画面")).toEqual(["一覧画面"]);
    expect(learnerText(design, "### （画面3の名前）")).toEqual([]);
  });

  it("\\# は # に戻して返す", () => {
    const { shape } = setup("plan");
    expect(learnerText(shape, "\\# メモ")).toEqual(["# メモ"]);
    expect(learnerText(shape, "- # メモ")).toEqual(["# メモ"]);
  });

  it("項目名を取ったあとの記号ももう 1 つ取る", () => {
    const { shape } = setup("plan");
    expect(learnerText(shape, "- 入力するもの: - 希望の日")).toEqual(["希望の日"]);
    expect(learnerText(shape, "- 入力するもの:\n  - 希望の日")).toEqual(["希望の日"]);
  });
});
