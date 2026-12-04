import { describe, expect, it } from "vitest";
import { provenanceMarks, wordsOf } from "../../../scripts/sim/provenance";
import type { CommandRecord, SubmissionRecord } from "../../../scripts/sim/state";

// 提出のコードの語と考察の用語が、その提出の前までの sim の出力に出ていたかを調べる（r2 の F3）

/** ts は toISOString と同じ形で、文字の順が時間の順になる */
const at = (n: string) => `2026-12-04T00:00:0${n.replace("t", "")}.000Z`;

function sub(ts: string, code: Partial<{ html: string; css: string; js: string; reflection: string }>, attempt = 1): SubmissionRecord {
  return {
    ts: at(ts),
    runId: "r",
    persona: "p",
    assignmentId: "x",
    attempt,
    html: "",
    css: "",
    js: "",
    reflection: "",
    ...code,
  } as SubmissionRecord;
}
function cmd(ts: string, output: string, injected?: CommandRecord["injected"]): CommandRecord {
  return { ts: at(ts), argv: ["lesson", "a"], exitCode: 0, output, ...(injected ? { injected } : {}) };
}

describe("wordsOf", () => {
  it("英字の語を、重ならない小文字で、出てきた順に返す。1文字の語は数えない", () => {
    expect(wordsOf("<H1>a</H1> <section> font-size: 16px; my_var", { katakana: false })).toEqual([
      "h1",
      "section",
      "font-size",
      "px",
      "my_var",
    ]);
  });
  it("katakana なら2文字以上のカタカナの語も返す。ひらがな・漢字・記号は語にしない", () => {
    expect(wordsOf("パディングで余白を、つけます。ブラウザ・タグ ア", { katakana: true })).toEqual(["パディング", "ブラウザ", "タグ"]);
    expect(wordsOf("パディングで余白を", { katakana: false })).toEqual([]);
  });
});

describe("provenanceMarks", () => {
  it("それまでの出力に無かったコードの語に印を付ける（大文字小文字は区別しない）", () => {
    const marks = provenanceMarks([sub("t2", { html: "<H1>a</H1><section>b</section>" })], [cmd("t1", "見出しは <h1> で書きます")]);
    expect(marks).toEqual([{ assignmentId: "x", attempt: 1, code: ["section"], reflection: [] }]);
  });

  it("提出よりあとの出力は数えない", () => {
    const subs = [sub("t2", { html: "<section>s</section>" })];
    expect(provenanceMarks(subs, [cmd("t3", "<section> を使います")])).toEqual([
      { assignmentId: "x", attempt: 1, code: ["section"], reflection: [] },
    ]);
    // 同じ時刻（提出の命令そのものの記録）も、まだ出ていない
    expect(provenanceMarks(subs, [cmd("t2", "<section> を使います")])).toHaveLength(1);
    expect(provenanceMarks(subs, [cmd("t1", "<section> を使います")])).toEqual([]);
  });

  it("考察の英字の語とカタカナの語に印を付ける", () => {
    const marks = provenanceMarks(
      [sub("t2", { css: "h1 { padding: 8px; }", reflection: "パディングで padding を広げました。ボタンの文字が見やすくなりました。" })],
      [cmd("t1", "h1 { padding: 8px; } で、文字のまわりがあきます。ボタンを押します")],
    );
    expect(marks).toEqual([{ assignmentId: "x", attempt: 1, code: [], reflection: ["パディング"] }]);
  });

  it("道具が入れたまちがいの語（injected の to）は、出ていたものとして扱う", () => {
    const injected = [{ file: "html" as const, line: 1, key: "html:html-h1-hl#0", from: "<h1>見出し</h1>", to: "<hl>見出し</h1>" }];
    const marks = provenanceMarks(
      [sub("t3", { html: "<hl>見出し</h1>" })],
      [cmd("t1", "見出しは <h1> で書きます"), cmd("t2", "実行結果: 見出し", injected)],
    );
    expect(marks).toEqual([]);
  });

  it("提出ごとに、それぞれの時刻までの出力で調べる。どちらも空の提出は返さない", () => {
    const marks = provenanceMarks(
      [sub("t2", { html: "<section>s</section>" }, 1), sub("t4", { html: "<section>s</section><footer>f</footer>" }, 2)],
      [cmd("t1", "<h1>"), cmd("t3", "<section> を使います")],
    );
    expect(marks).toEqual([
      { assignmentId: "x", attempt: 1, code: ["section"], reflection: [] },
      { assignmentId: "x", attempt: 2, code: ["footer"], reflection: [] },
    ]);
  });

  it("output の無い古い命令の記録も読める", () => {
    const old = { ts: at("t1"), argv: ["course"], exitCode: 0 } as unknown as CommandRecord;
    expect(provenanceMarks([sub("t2", { html: "<h1>x</h1>" })], [old])).toEqual([
      { assignmentId: "x", attempt: 1, code: ["h1"], reflection: [] },
    ]);
  });
});

describe("provenanceMarks: メンターのヒント", () => {
  it("提出より前に受け取ったヒントの語は、出ていたものとして扱う。あとのヒントは数えない", () => {
    const subs = [sub("t2", { html: "<section>s</section>" })];
    const early = [{ ts: at("t1"), hint: "section を使うといいですよ" }];
    expect(provenanceMarks(subs, [], early)).toEqual([]);
    const late = [{ ts: at("t3"), hint: "section を使うといいですよ" }];
    expect(provenanceMarks(subs, [], late)).toHaveLength(1);
    expect(provenanceMarks(subs, [])).toHaveLength(1);
  });
});
