import { describe, expect, it } from "vitest";
import { loadAllPhases } from "@/lib/content/phase";
import { blankRows, daysNote, headingKey, parseTemplate, type Part } from "@/lib/phases/structured";

const TASKS = ["残り日数: ", " 日（試作 ", " 日 + 本番化 ", " 日）"];
const SCREENS = ["画面（全部で ", " 画面）"];

describe("blankRows（書き込む所を 1 つずつの行にする）", () => {
  it("タスク分解は「残り日数／日」「試作／日」「本番化／日」、要件定義は「全部で／画面」", () => {
    expect(blankRows(TASKS)).toEqual([
      { before: "残り日数", after: "日" },
      { before: "試作", after: "日" },
      { before: "本番化", after: "日" },
    ]);
    expect(blankRows(SCREENS)).toEqual([{ before: "全部で", after: "画面" }]);
  });

  it("ひな形の書き込む所と同じ切り方（今のひな形から読む）", () => {
    const tasks = parseTemplate(loadAllPhases().find((p) => p.id === "tasks")!.template);
    const part = tasks.root.parts[0];
    expect(part.kind === "blanks" && blankRows(part.pieces).map((r) => r.before)).toEqual(["残り日数", "試作", "本番化"]);
  });

  it("今のひな形の書き込む所は、語を落とさない（○ の前後 1 語ずつで、文が全部出る）", () => {
    // blankRows は ○ の直前の 1 語と直後の 1 語だけを出す。それより多い語があるひな形を足したら、blankRows を直す
    const words = (s: string) => s.split(/[\s（）()：:+、,]+/).filter(Boolean);
    let checked = 0;
    for (const phase of loadAllPhases()) {
      const shape = parseTemplate(phase.template);
      const found: { pieces: string[]; heading: string | null }[] = [];
      const collect = (parts: Part[]) => {
        for (const p of parts) if (p.kind === "blanks") found.push({ pieces: p.pieces, heading: null });
      };
      collect(shape.root.parts);
      for (const sec of shape.sections) {
        if (sec.headingPieces) found.push({ pieces: sec.headingPieces, heading: sec.heading });
        collect(sec.parts);
        sec.subsections.forEach((sub) => collect(sub.parts));
        if (sec.repeat) collect(sec.repeat.parts);
      }
      for (const { pieces, heading } of found) {
        checked++;
        const last = pieces.length - 1;
        pieces.forEach((piece, i) => {
          const n = words(piece).length;
          if (i === 0) {
            // 見出しの書き込む所は、最初の語までが見出し（legend の headingKey）に出る
            const shown = heading ? words(headingKey(heading)).length + 1 : 1;
            expect(n, `${phase.id}: 「${piece}」`).toBeLessThanOrEqual(shown);
          } else {
            expect(n, `${phase.id}: 「${piece}」`).toBeLessThanOrEqual(i === last ? 1 : 2);
          }
        });
      }
    }
    expect(checked).toBeGreaterThanOrEqual(2);
  });

  it("前や後ろに語が無ければ空", () => {
    expect(blankRows(["", " 日"])).toEqual([{ before: "", after: "日" }]);
    expect(blankRows(["名前: ", ""])).toEqual([{ before: "名前", after: "" }]);
  });
});

describe("daysNote（試作と本番化の合計と、残り日数の比べ）", () => {
  const rows = blankRows(TASKS);
  it("合う", () => {
    expect(daysNote(rows, ["50", "35", "15"])).toBe("試作と本番化で、合わせて 50 日です。残り日数と合っています");
  });
  it("少ない", () => {
    expect(daysNote(rows, ["50", "30", "15"])).toBe(
      "試作と本番化で、合わせて 45 日です。残り日数より 5 日少ないので、5 日は予備になります",
    );
  });
  it("多い", () => {
    expect(daysNote(rows, ["50", "40", "15"])).toBe(
      "試作と本番化で、合わせて 55 日です。残り日数より 5 日多いので、どちらかを減らしましょう",
    );
  });
  it("全角の数字も読む・前後の空白は気にしない", () => {
    expect(daysNote(rows, ["５０", " ３５ ", "15"])).toBe("試作と本番化で、合わせて 50 日です。残り日数と合っています");
  });
  it("空や数でない所があれば null", () => {
    expect(daysNote(rows, ["50", "", "15"])).toBeNull();
    expect(daysNote(rows, ["50", "三十", "15"])).toBeNull();
    expect(daysNote(rows, ["50", "3.5", "15"])).toBeNull();
    expect(daysNote(rows, ["50", "35"])).toBeNull();
  });
  it("タスク分解以外の書き込む所は null", () => {
    expect(daysNote(blankRows(SCREENS), ["3"])).toBeNull();
    expect(daysNote(blankRows(["試作 ", " 日 + 残り日数 ", " 日 + 本番化 ", " 日"]), ["1", "2", "3"])).toBeNull();
  });
});
