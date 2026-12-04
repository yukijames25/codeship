import { describe, expect, test } from "vitest";
import { assignmentFileSchema } from "@/lib/content/schema";

function fileWith(check: Record<string, unknown>) {
  return {
    id: "x",
    write_in: "html",
    lesson: "day1-html",
    title: "t",
    day: 1,
    order: 1,
    points: 10,
    statement: "s",
    reflection_prompt: "r",
    starter: { html: "", css: "", js: "" },
    criteria: [{ id: "c1", condition: "c", deduct: 1, explain: "e", check }],
  };
}

const valid = (check: Record<string, unknown>) => assignmentFileSchema.safeParse(fileWith(check)).success;

describe("html_has の selector", () => {
  test.each(["h1", "p", "ul > li", "#main .item", "a[href]", "li:first-child", "h1, h2"])("正しいセレクタは通る: %s", (selector) => {
    expect(valid({ type: "html_has", selector })).toBe(true);
  });

  test.each(["h1[", "p:nth-child(", "a,,b", "h1 {", "h1}", "p::before"])(
    "判定に使えないセレクタは content:check の時点で落とす: %s",
    (selector) => {
      const r = assignmentFileSchema.safeParse(fileWith({ type: "html_has", selector }));
      expect(r.success).toBe(false);
      expect(JSON.stringify(r.error?.issues)).toContain("セレクタ");
    },
  );
});

describe("html_has の min と max", () => {
  test("max: 0 は通る", () => {
    const r = assignmentFileSchema.safeParse(fileWith({ type: "html_has", selector: "h1 p", max: 0 }));
    expect(r.success).toBe(true);
    expect(r.data?.criteria[0].check).toEqual({ type: "html_has", selector: "h1 p", max: 0 });
  });
  test("min > max は落とす", () => {
    expect(valid({ type: "html_has", selector: "p", min: 2, max: 1 })).toBe(false);
  });
  test("max は 0 以上の整数", () => {
    expect(valid({ type: "html_has", selector: "p", max: -1 })).toBe(false);
    expect(valid({ type: "html_has", selector: "p", max: 1.5 })).toBe(false);
  });
  test("max があれば min: 0 も書ける", () => {
    expect(valid({ type: "html_has", selector: "p", min: 0, max: 2 })).toBe(true);
  });
});

describe("css_has の selector", () => {
  test.each(["h1", "ul > li", ".box:hover", "p::before", "h1, h2"])("正しいセレクタは通る: %s", (selector) => {
    expect(valid({ type: "css_has", property: "color", selector })).toBe(true);
  });

  test("selector を省略してもよい", () => {
    expect(valid({ type: "css_has", property: "color" })).toBe(true);
  });

  test.each(["h1 {", "h1}", "h1[", "a { color: red } b", "/* c */ h1", "h1;"])(
    "CSS のセレクタとして読めないものは落とす: %s",
    (selector) => {
      const r = assignmentFileSchema.safeParse(fileWith({ type: "css_has", property: "color", selector }));
      expect(r.success).toBe(false);
      expect(JSON.stringify(r.error?.issues)).toContain("セレクタ");
    },
  );
});

describe("css_has の property", () => {
  test("文字列でも、空でない配列でもよい", () => {
    expect(valid({ type: "css_has", property: "color" })).toBe(true);
    expect(valid({ type: "css_has", property: ["margin", "padding"] })).toBe(true);
    expect(valid({ type: "css_has", property: ["margin"], selector: "p" })).toBe(true);
  });
  test("空の配列や空の文字列は落とす", () => {
    expect(valid({ type: "css_has", property: [] })).toBe(false);
    expect(valid({ type: "css_has", property: [""] })).toBe(false);
    expect(valid({ type: "css_has", property: "" })).toBe(false);
  });
});

describe("js_uses / js_not_uses の node", () => {
  test("文字列でも、空でない配列でもよい", () => {
    expect(valid({ type: "js_uses", node: "ForStatement" })).toBe(true);
    expect(valid({ type: "js_not_uses", node: ["WhileStatement", "DoWhileStatement"] })).toBe(true);
    expect(valid({ type: "js_uses", node: ["ForStatement"] })).toBe(true);
  });
  test("空の配列や、ノード名の形でないものは落とす", () => {
    expect(valid({ type: "js_not_uses", node: [] })).toBe(false);
    expect(valid({ type: "js_not_uses", node: ["while"] })).toBe(false);
    expect(valid({ type: "js_uses", node: "for" })).toBe(false);
  });
});

describe("write_in と lesson", () => {
  const base: Record<string, unknown> = fileWith({ type: "ai" });
  delete base.write_in;
  delete base.lesson;
  const parse = (extra: Record<string, unknown>) => assignmentFileSchema.safeParse({ ...base, ...extra });

  test("write_in がなければ失敗", () => {
    expect(parse({ lesson: "day1-html" }).success).toBe(false);
  });
  test("lesson がなければ失敗", () => {
    expect(parse({ write_in: "html" }).success).toBe(false);
  });
  test("write_in: py は失敗", () => {
    expect(parse({ write_in: "py", lesson: "day1-html" }).success).toBe(false);
  });
  test("lesson の id 形式が不正なら失敗", () => {
    expect(parse({ write_in: "html", lesson: "Bad_ID" }).success).toBe(false);
  });
  test("正しければ writeIn / lesson に変換される", () => {
    const r = parse({ write_in: "css", lesson: "day3-css" });
    expect(r.success && r.data.writeIn).toBe("css");
    expect(r.success && r.data.lesson).toBe("day3-css");
  });
  test("write_in は1つでも、重ならない1つ以上の列でもよい（最初が writeIn、全部が writeTabs）", () => {
    const ok = (write_in: unknown) => {
      const r = parse({ write_in, lesson: "day1-html" });
      if (!r.success) throw new Error(JSON.stringify(r.error.issues));
      return r.data;
    };
    expect(ok("css")).toMatchObject({ writeIn: "css", writeTabs: ["css"] });
    expect(ok(["html", "css"])).toMatchObject({ writeIn: "html", writeTabs: ["html", "css"] });
    expect(ok(["css", "html", "js"])).toMatchObject({ writeIn: "css", writeTabs: ["css", "html", "js"] });
    expect(ok(["js"])).toMatchObject({ writeIn: "js", writeTabs: ["js"] });
  });
  test("空の列・重なる列・知らないタブの入った列は失敗", () => {
    expect(parse({ write_in: [], lesson: "day1-html" }).success).toBe(false);
    expect(parse({ write_in: ["html", "html"], lesson: "day1-html" }).success).toBe(false);
    expect(parse({ write_in: ["html", "py"], lesson: "day1-html" }).success).toBe(false);
  });
});

describe("基準の label", () => {
  const withLabel = (label: unknown) => {
    const f = fileWith({ type: "ai" });
    return { ...f, criteria: [{ ...f.criteria[0], label }] };
  };
  test("label の無い基準は通り、label のキーを作らない", () => {
    const r = assignmentFileSchema.safeParse(fileWith({ type: "ai" }));
    expect(r.success).toBe(true);
    expect(r.data && "label" in r.data.criteria[0]).toBe(false);
  });
  test("label のある基準は通る", () => {
    const r = assignmentFileSchema.safeParse(withLabel("見出しが書かれている"));
    expect(r.success).toBe(true);
    expect(r.data?.criteria[0].label).toBe("見出しが書かれている");
  });
  test("空の label は落とす", () => {
    expect(assignmentFileSchema.safeParse(withLabel("")).success).toBe(false);
  });
});
