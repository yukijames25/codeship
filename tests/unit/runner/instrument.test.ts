import { describe, expect, test } from "vitest";
import { instrumentLoops, LOOP_GUARD_FN } from "@/lib/runner/instrument";

function code(js: string): string {
  const r = instrumentLoops(js);
  if (!r.ok) throw new Error("expected ok");
  return r.code;
}

function run(js: string, ret: string, calls: number[] = []) {
  return new Function("__codeshipLoopGuard", code(js) + ";return " + ret)((n: number) => {
    calls.push(n);
  });
}

describe("instrumentLoops", () => {
  test("LOOP_GUARD_FN の名前", () => {
    expect(LOOP_GUARD_FN).toBe("__codeshipLoopGuard");
  });

  test("while(true){} の本体にガードが入る", () => {
    expect(code("while(true){}")).toContain("__codeshipLoopGuard(0)");
  });

  test("波かっこの無い for の本体を包む", () => {
    expect(code("for(let i=0;i<3;i++) console.log(i)")).toMatch(
      /\{\s*__codeshipLoopGuard\(0\);\s*console\.log\(i\)\s*\}/,
    );
  });

  test("入れ子のループには別の番号が付く（外が 0、内が 1）", () => {
    const c = code("for(;;){ while(x){ } }");
    expect(c).toMatch(/for\(;;\)\{\s*__codeshipLoopGuard\(0\);\s*while\(x\)\{\s*__codeshipLoopGuard\(1\);/);
  });

  test("ガードを入れても元の出力が変わらない", () => {
    expect(run("let s='';for(let i=1;i<=3;i++){s+=i}", "s")).toBe("123");
  });

  test("ループの無いコードはそのまま", () => {
    expect(code("const a = 1;")).toBe("const a = 1;");
  });

  test("構文エラーは ok:false と行・列を返す", () => {
    const r = instrumentLoops("for(let i=0;i<3;i++ {");
    expect(r).toEqual({ ok: false, error: expect.objectContaining({ line: 1 }) });
    if (!r.ok) {
      expect(typeof r.error.column).toBe("number");
      expect(r.error.message).not.toBe("");
    }
  });

  test("2行目の構文エラーは line:2", () => {
    const r = instrumentLoops("let a = 1;\nlet = = 2;");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.line).toBe(2);
  });

  test("全種類のループに入る", () => {
    const c = code(
      "for(;;) a(); for(var k in o) b(); for(const v of arr) c(); while(x) d(); do e(); while(y);",
    );
    for (let n = 0; n < 5; n++) expect(c).toContain(`__codeshipLoopGuard(${n});`);
    expect(c).not.toContain("__codeshipLoopGuard(5)");
  });

  test("空文の本体 while(x); を包む", () => {
    const c = code("let n=0; while(n++<3);");
    expect(c).toMatch(/while\(n\+\+<3\)\s*\{\s*__codeshipLoopGuard\(0\);\s*;?\s*\}/);
    const calls: number[] = [];
    expect(run("let n=0; while(n++<3);", "n", calls)).toBe(4);
    expect(calls).toEqual([0, 0, 0]);
  });

  test("do-while の本体にも入り、動作は変わらない", () => {
    const calls: number[] = [];
    expect(run("let n=0; do n++; while(n<3);", "n", calls)).toBe(3);
    expect(calls).toEqual([0, 0, 0]);
  });

  test("関数・アロー関数・クラスメソッド内のループにも入る", () => {
    const calls: number[] = [];
    const js = `
      function f(){ let s=0; for(let i=0;i<2;i++) s++; return s }
      const g = () => { let s=0; while(s<2) s++; return s };
      class C { m(){ let s=0; for(const x of [1,2,3]) s+=x; return s } }
      const r = [f(), g(), new C().m()].join(",");
    `;
    expect(run(js, "r", calls)).toBe("2,2,6");
    expect(calls).toEqual([0, 0, 1, 1, 2, 2, 2]);
  });

  test("ラベル付きループでも continue / break label が動く", () => {
    const js = `
      let s='';
      outer: for(let i=0;i<3;i++){
        for(let j=0;j<3;j++){
          if(j===1) continue outer;
          if(i===2) break outer;
          s+=i+''+j+' ';
        }
      }
    `;
    const calls: number[] = [];
    expect(run(js, "s", calls)).toBe("00 10 ");
    expect(code(js)).toContain("outer: for");
  });

  test("ラベル付きで波かっこ無しの本体も壊れない", () => {
    expect(run("let n=0; a: while(n<5) { n++; if(n==2) break a }", "n")).toBe(2);
    expect(run("let n=0; a: for(;n<5;) n++", "n")).toBe(5);
  });

  test("本体が入れ子の波かっこ無しループでも番号は出現順", () => {
    const calls: number[] = [];
    run("for(let i=0;i<2;i++) for(let j=0;j<2;j++) ;", "0", calls);
    expect(calls).toEqual([0, 1, 1, 0, 1, 1]);
  });
  test("loops に差し込んだループの数を返す", () => {
    const r = instrumentLoops("for(;;){ while(x){} } do {} while(y)");
    expect(r.ok && r.loops).toBe(3);
    const none = instrumentLoops("let a = 1;");
    expect(none.ok && none.loops).toBe(0);
  });

  test("firstId で番号をずらせる", () => {
    const r = instrumentLoops("for(;;){ while(x){} }", { firstId: 5 });
    if (!r.ok) throw new Error("expected ok");
    expect(r.code).toContain(`${LOOP_GUARD_FN}(5)`);
    expect(r.code).toContain(`${LOOP_GUARD_FN}(6)`);
    expect(r.code).not.toContain(`${LOOP_GUARD_FN}(0)`);
  });

  test("allowReturnOutsideFunction で関数の外の return を許す（イベントハンドラ属性用）", () => {
    expect(instrumentLoops("while(a){ return false }").ok).toBe(false);
    const r = instrumentLoops("while(a){ return false }", { allowReturnOutsideFunction: true });
    expect(r.ok).toBe(true);
  });
});
