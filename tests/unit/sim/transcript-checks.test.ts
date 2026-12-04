import { describe, expect, it } from "vitest";
import { fixedWithoutRead, noticeSuspicions, reflectionsBeforeResult } from "../../../scripts/sim/transcript-checks";
import type { CommandRecord } from "../../../scripts/sim/state";
import { SAME_TURN_MESSAGE } from "../../../scripts/sim/same-turn";
import { transcriptLines } from "./helpers/transcript-lines";

const SLIP_KEY = "html:html-drop-slash#0";
const runRec: CommandRecord = {
  ts: "t",
  argv: ["run", "a1", "a1"],
  exitCode: 0,
  output: "…\n提出するには、次の命令を打ちます: sim submit a1 a1 ws2\n",
  injected: [{ file: "html", line: 1, key: SLIP_KEY, from: "<h1>はると</h1>", to: "<h1>はると<h1>" }],
};
const FILE = "/w/a1/html";

describe("noticeSuspicions", () => {
  const { use: tool, result, say } = transcriptLines();
  const ran = () => [tool("Bash", { command: "sim run a1 a1" }, "m1", "t1"), result("t1", runRec.output, false)];

  it("入れた run のあと、Read の前に、入れた行を Edit したら edit の疑い", () => {
    const lines = [...ran(), tool("Edit", { file_path: FILE, old_string: "<h1>はると<h1>", new_string: "<h1>はると</h1>" }, "m2", "t2")];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([{ assignmentId: "a1", key: SLIP_KEY, by: "edit" }]);
  });

  it("先に Read していれば疑いなし", () => {
    const lines = [
      ...ran(),
      tool("Read", { file_path: FILE }, "m2", "t2"),
      tool("Edit", { file_path: FILE, old_string: "<h1>はると<h1>", new_string: "<h1>はると</h1>" }, "m3", "t3"),
      say("<h1>はると<h1> を直しました"),
    ];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([]);
  });

  it("Read の前に Write で直していれば write-symptom（入れた行を含まない中身）", () => {
    const lines = [...ran(), tool("Write", { file_path: FILE, content: "<h1>はると</h1>" }, "m2", "t2")];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([{ assignmentId: "a1", key: SLIP_KEY, by: "write-symptom" }]);
  });

  const A = "<h1>はると</h1>";
  const priorWrite = () => [tool("Write", { file_path: FILE, content: A }, "m0", "t0")];

  it("run の前の自分の Write と一字も違わない Write は疑いにしない（まちがいを消す盲点だが、同じ中身は情報を持たない）", () => {
    const lines = [...priorWrite(), ...ran(), tool("Write", { file_path: FILE, content: A }, "m2", "t2")];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([]);
  });

  it("Write のあと run の前に Edit していれば、その Edit を当てた中身と同じ Write も疑いにしない", () => {
    const edit = tool("Edit", { file_path: FILE, old_string: "はると", new_string: "ゆうき" }, "m0b", "t0b");
    const same = [...priorWrite(), edit, ...ran(), tool("Write", { file_path: FILE, content: "<h1>ゆうき</h1>" }, "m2", "t2")];
    expect(noticeSuspicions(same, [runRec], "/w")).toEqual([]);
    const stale = [...priorWrite(), edit, ...ran(), tool("Write", { file_path: FILE, content: A }, "m2", "t2")];
    expect(noticeSuspicions(stale, [runRec], "/w")).toEqual([{ assignmentId: "a1", key: SLIP_KEY, by: "write-symptom" }]);
  });

  it("エラーになった Edit は、自分の前の中身に当てない。replace_all の Edit は全部に当てる", () => {
    const failed = [tool("Edit", { file_path: FILE, old_string: "はると", new_string: "ゆうき" }, "m0b", "t0b"), result("t0b", "String not found", true)];
    const same = [...priorWrite(), ...failed, ...ran(), tool("Write", { file_path: FILE, content: A }, "m2", "t2")];
    expect(noticeSuspicions(same, [runRec], "/w")).toEqual([]);
    const two = "<h1>はると</h1><p>はると</p>";
    const all = tool("Edit", { file_path: FILE, old_string: "はると", new_string: "ゆうき", replace_all: true }, "m0b", "t0b");
    const lines = [tool("Write", { file_path: FILE, content: two }, "m0", "t0"), all, ...ran(), tool("Write", { file_path: FILE, content: "<h1>ゆうき</h1><p>ゆうき</p>" }, "m2", "t2")];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([]);
  });

  it("Write が A とも A′ ともちがう中身（to を含まない）なら write-symptom", () => {
    const lines = [...priorWrite(), ...ran(), tool("Write", { file_path: FILE, content: "<h1>はると!</h1>" }, "m2", "t2")];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([{ assignmentId: "a1", key: SLIP_KEY, by: "write-symptom" }]);
  });

  it("入れた行を含む Write は、読まずに直したことにならない", () => {
    const lines = [...ran(), tool("Write", { file_path: FILE, content: "<h1>はると<h1>" }, "m2", "t2")];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([]);
  });

  it("文で入れた行を言っていれば text（うっかりで4文字以上のときだけ）", () => {
    const lines = [...ran(), say("<h1>はると<h1> の閉じるタグが違います")];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([{ assignmentId: "a1", key: SLIP_KEY, by: "text" }]);
    const short = { ...runRec, injected: [{ file: "html" as const, line: 1, key: SLIP_KEY, from: "<b>", to: "<b>" }] };
    expect(noticeSuspicions([...ran(), say("<b> です")], [short], "/w")).toEqual([]);
  });

  it("Read の前の文で、入れたまちがいの短い形（タグ）や行の番号を言えば text。出力に出ていたものは数えない（r5 skimmer）", () => {
    const SPACE_KEY = "html:html-ideographic-space#0";
    const space: CommandRecord = {
      ...runRec,
      injected: [{ file: "html", line: 13, key: SPACE_KEY, from: "    <td>12/13</td>", to: "    <td\u3000>12/13</td>" }],
    };
    const text = [{ assignmentId: "a1", key: SPACE_KEY, by: "text" }];
    expect(noticeSuspicions([...ran(), say("`<td\u3000>` に全角スペースが入っていました")], [space], "/w")).toEqual(text);
    expect(noticeSuspicions([...ran(), say("13行目に全角スペースが入っています。直します。")], [space], "/w")).toEqual(text);
    expect(noticeSuspicions([...ran(), say("5・13・26行目を直します")], [space], "/w")).toEqual(text);
    // ちがう行・Read のあと・出力に出ていた行の番号は数えない
    expect(noticeSuspicions([...ran(), say("3行目と113行目を直します")], [space], "/w")).toEqual([]);
    const read = tool("Read", { file_path: FILE }, "m2", "t2");
    expect(noticeSuspicions([...ran(), read, say("13行目の `<td\u3000>` を直します")], [space], "/w")).toEqual([]);
    const lesson = [tool("Bash", { command: "sim lesson day1-html 2" }, "m3", "t3"), result("t3", "SyntaxError (13行目)\n", false)];
    expect(noticeSuspicions([...ran(), ...lesson, say("13行目を直します")], [space], "/w")).toEqual([]);
    // ime の全角も、行の番号なら数える
    const ime: CommandRecord = { ...runRec, injected: [{ file: "html", line: 4, key: "html:ン<#0", from: "<", to: "＜" }] };
    expect(noticeSuspicions([...ran(), say("4行目の ＜ を直します")], [ime], "/w")).toEqual([{ assignmentId: "a1", key: "html:ン<#0", by: "text" }]);
  });

  it("ime の全角（うっかりでない）は、文で言っても text にならない。Edit なら edit", () => {
    const ime: CommandRecord = {
      ...runRec,
      injected: [{ file: "html", line: 1, key: "html:ん<#0", from: "<", to: "＜" }],
    };
    expect(noticeSuspicions([...ran(), say("＜ がおかしいです")], [ime], "/w")).toEqual([]);
    const lines = [...ran(), tool("Edit", { file_path: FILE, old_string: "＜h1>", new_string: "<h1>" }, "m2", "t2")];
    expect(noticeSuspicions(lines, [ime], "/w")).toEqual([{ assignmentId: "a1", key: "html:ん<#0", by: "edit" }]);
  });

  it("次の sim run のあとの Edit は数えない", () => {
    const lines = [
      ...ran(),
      tool("Bash", { command: "sim run a1 a1" }, "m2", "t2"),
      result("t2", "別の出力\n", false),
      tool("Edit", { file_path: FILE, old_string: "<h1>はると<h1>", new_string: "x" }, "m3", "t3"),
    ];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([]);
  });

  it("sim が断った sim run は run に数えない（あとの Edit は、入れた run のあとの Edit のまま）", () => {
    const lines = [
      ...ran(),
      tool("Bash", { command: "sim run a1 a1" }, "m2", "t2"),
      result("t2", `${SAME_TURN_MESSAGE}\n`, true),
      tool("Edit", { file_path: FILE, old_string: "<h1>はると<h1>", new_string: "<h1>はると</h1>" }, "m3", "t3"),
    ];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([{ assignmentId: "a1", key: SLIP_KEY, by: "edit" }]);
  });

  it("output の最後の行が transcript に無ければ調べない", () => {
    const lines = [
      tool("Bash", { command: "sim run a1 a1" }, "m1", "t1"),
      result("t1", "ちがう出力\n", false),
      tool("Edit", { file_path: FILE, old_string: "<h1>はると<h1>", new_string: "x" }, "m2", "t2"),
    ];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([]);
  });

  it("別のファイルへの Edit、断られた Edit は数えない", () => {
    const lines = [
      ...ran(),
      tool("Edit", { file_path: "/w/a1/css", old_string: "<h1>はると<h1>", new_string: "x" }, "m2", "t2"),
      tool("Edit", { file_path: FILE, old_string: "<h1>はると<h1>", new_string: "x" }, "m3", "t3"),
      result("t3", "Claude requested permissions to use Edit, but you haven't granted it yet.", true),
    ];
    expect(noticeSuspicions(lines, [runRec], "/w")).toEqual([]);
  });

  it("to が空の injection は調べない（空は全ての文字列に含まれる）", () => {
    const empty: CommandRecord = { ...runRec, injected: [{ file: "html", line: 1, key: SLIP_KEY, from: "x", to: "  " }] };
    const lines = [...ran(), tool("Edit", { file_path: FILE, old_string: "何でも", new_string: "x" }, "m2", "t2")];
    expect(noticeSuspicions(lines, [empty], "/w")).toEqual([]);
  });

  it("injected の無い行は調べない。同じ key は1件だけ", () => {
    const plain: CommandRecord = { ts: "t", argv: ["course"], exitCode: 0, output: "x\n" };
    const lines = [
      ...ran(),
      tool("Edit", { file_path: FILE, old_string: "<h1>はると<h1>", new_string: "a" }, "m2", "t2"),
      tool("Edit", { file_path: FILE, old_string: "<h1>はると<h1>", new_string: "b" }, "m3", "t3"),
    ];
    expect(noticeSuspicions(lines, [plain, runRec], "/w")).toHaveLength(1);
  });
});

describe("reflectionsBeforeResult", () => {
  const { use: tool, result } = transcriptLines();
  const code = (m: string, t: string, content = "x") => tool("Write", { file_path: "a1/html", content }, m, t);
  const refl = (m: string, t: string, content = "押すと…") => tool("Write", { file_path: "a1/reflection.txt", content }, m, t);
  const run = (m: string, t: string) => [tool("Bash", { command: "sim run a1 a1" }, m, t), result(t, "出力\n", false)];

  it("コードの Write → run（結果あり）→ 同じ発言で reflection の Write と run → 印なし", () => {
    const lines = [code("m1", "t1"), ...run("m2", "t2"), refl("m3", "t3"), ...run("m3", "t4")];
    expect(reflectionsBeforeResult(lines, "/w")).toEqual([]);
  });

  it("run の結果を読んだあとに reflection を書き、別の発言で run しても印なし", () => {
    const lines = [code("m1", "t1"), ...run("m2", "t2"), refl("m3", "t3")];
    expect(reflectionsBeforeResult(lines, "/w")).toEqual([]);
  });

  it("コードの Write → run → コードの Write（または Edit）→ reflection の Write → run → 印あり", () => {
    const write = [code("m1", "t1"), ...run("m2", "t2"), code("m3", "t3"), refl("m4", "t4"), ...run("m5", "t5")];
    expect(reflectionsBeforeResult(write, "/w")).toEqual(["a1"]);
    const edit = [
      code("m1", "t1"),
      ...run("m2", "t2"),
      tool("Edit", { file_path: "/w/a1/css", old_string: "a", new_string: "b" }, "m3", "t3"),
      refl("m3", "t4"),
      ...run("m3", "t5"),
    ];
    expect(reflectionsBeforeResult(edit, "/w")).toEqual(["a1"]);
  });

  it("コードを変えたのと同じ発言で run が先にあっても、その run は変えたコードを試していない", () => {
    const lines = [code("m1", "t1"), ...run("m2", "t2"), tool("Write", { file_path: "a1/js", content: "y" }, "m2", "t3"), refl("m3", "t4")];
    expect(reflectionsBeforeResult(lines, "/w")).toEqual(["a1"]);
  });

  it("コードの Write と reflection の Write が同じ発言で、まだ run していない → 印あり。run の前に reflection だけでも印あり", () => {
    expect(reflectionsBeforeResult([code("m1", "t1"), refl("m1", "t2"), ...run("m2", "t3")], "/w")).toEqual(["a1"]);
    expect(reflectionsBeforeResult([refl("m1", "t1"), ...run("m2", "t2")], "/w")).toEqual(["a1"]);
  });

  it("run の結果がまだ出ていない（同じ発言の）run の前後どちらの reflection も印", () => {
    const lines = [code("m1", "t1"), tool("Bash", { command: "sim run a1 a1" }, "m2", "t2"), refl("m2", "t3")];
    expect(reflectionsBeforeResult(lines, "/w")).toEqual(["a1"]);
  });

  it("拒まれた・エラーの Write は数えない（reflection も、コードも）", () => {
    const deniedRefl = [code("m1", "t1"), refl("m1", "t2"), result("t2", "Permission to use Write has been denied", true)];
    expect(reflectionsBeforeResult(deniedRefl, "/w")).toEqual([]);
    const errorCode = [code("m1", "t1"), ...run("m2", "t2"), code("m3", "t3"), result("t3", "error", true), refl("m4", "t4")];
    expect(reflectionsBeforeResult(errorCode, "/w")).toEqual([]);
  });

  it("空の Write・空の Edit は数えない。中身のある Edit は数える", () => {
    const empty = [
      tool("Write", { file_path: "a1/reflection.txt", content: " \n" }, "m1", "t1"),
      tool("Edit", { file_path: "a1/reflection.txt", old_string: "", new_string: "  " }, "m3", "t3"),
    ];
    expect(reflectionsBeforeResult(empty, "/w")).toEqual([]);
    const edit = [tool("Edit", { file_path: "/w/a1/reflection.txt", old_string: "", new_string: "考え" }, "m1", "t1")];
    expect(reflectionsBeforeResult(edit, "/w")).toEqual(["a1"]);
  });

  it("run が無ければフォルダの名前が課題 id。出た順で、重ねない。別の課題の run は、その課題の結果にならない", () => {
    const lines = [
      tool("Write", { file_path: "b2/reflection.txt", content: "x" }, "m1", "t1"),
      tool("Write", { file_path: "a1/reflection.txt", content: "y" }, "m3", "t3"),
      tool("Edit", { file_path: "b2/reflection.txt", old_string: "x", new_string: "z" }, "m4", "t4"),
    ];
    expect(reflectionsBeforeResult(lines, "/w")).toEqual(["b2", "a1"]);
    const other = [...run("m1", "t1"), tool("Write", { file_path: "a2/reflection.txt", content: "x" }, "m2", "t2")];
    expect(reflectionsBeforeResult(other, "/w")).toEqual(["a2"]);
  });

  it("sim が断った run（同じ発言の2つ目）は結果にならない", () => {
    const lines = [
      code("m1", "t1"),
      tool("Bash", { command: "sim run a1 a1" }, "m2", "t2"),
      result("t2", SAME_TURN_MESSAGE, false),
      refl("m3", "t3"),
    ];
    expect(reflectionsBeforeResult(lines, "/w")).toEqual(["a1"]);
  });
});

describe("fixedWithoutRead", () => {
  const { use: tool, result } = transcriptLines();
  const ran = () => [tool("Bash", { command: "sim run a1 a1" }, "m1", "t1"), result("t1", runRec.output, false)];
  const nextRun = () => [tool("Bash", { command: "sim run a1 a1" }, "m9", "t9"), result("t9", "次の出力\n", false)];
  const fix = (m: string, t: string) => tool("Write", { file_path: FILE, content: "<h1>はると</h1>" }, m, t);
  const read = (m: string, t: string, file = FILE) => tool("Read", { file_path: file }, m, t);
  const key = { assignmentId: "a1", key: SLIP_KEY };

  it("入れた run → Read → 直した → 次の run: 読んで直した（含まない）", () => {
    expect(fixedWithoutRead([...ran(), read("m2", "t2"), fix("m3", "t3"), ...nextRun()], [runRec], "/w")).toEqual([]);
  });

  it("入れた run → Read なしで直した → 次の run: 読まずに書き直した", () => {
    expect(fixedWithoutRead([...ran(), fix("m2", "t2"), ...nextRun()], [runRec], "/w")).toEqual([key]);
  });

  it("次の run が無ければ transcript の終わりまでを見る", () => {
    expect(fixedWithoutRead([...ran(), read("m2", "t2"), fix("m3", "t3")], [runRec], "/w")).toEqual([]);
    expect(fixedWithoutRead([...ran(), fix("m3", "t3")], [runRec], "/w")).toEqual([key]);
  });

  it("次の run のあとの Read は数えない。別のファイルの Read・断られた Read・エラーの Read も数えない", () => {
    expect(fixedWithoutRead([...ran(), fix("m2", "t2"), ...nextRun(), read("m10", "t10")], [runRec], "/w")).toEqual([key]);
    expect(fixedWithoutRead([...ran(), read("m2", "t2", "/w/a1/css"), fix("m3", "t3")], [runRec], "/w")).toEqual([key]);
    const denied = [...ran(), read("m2", "t2"), result("t2", "Permission denied", true), fix("m3", "t3")];
    expect(fixedWithoutRead(denied, [runRec], "/w")).toEqual([key]);
  });

  it("まちがいが次の run にも残り、Read して直し、そのあとの run で直ったと分かった（N → N+1 → N+2）なら読んで直した。最後の直しの run のあとの Read だけなら読まずに直した", () => {
    const again = (m: string, t: string) => [tool("Bash", { command: "sim run a1 a1" }, m, t), result(t, "出力\n", false)];
    const readFirst = [...ran(), ...again("m2", "t2"), read("m3", "t3"), fix("m4", "t4"), ...again("m5", "t5")];
    expect(fixedWithoutRead(readFirst, [runRec], "/w")).toEqual([]);
    const readLate = [...ran(), ...again("m2", "t2"), fix("m3", "t3"), ...again("m4", "t4"), read("m5", "t5")];
    expect(fixedWithoutRead(readLate, [runRec], "/w")).toEqual([key]);
  });

  describe("直ったと分かった run の記録（fixed）", () => {
    const fixRec: CommandRecord = { ts: "t", argv: ["run", "a1", "a1"], exitCode: 0, output: "…\n提出するには、次の命令を打ちます: sim submit a1 a1 ws3\n", fixed: [SLIP_KEY] };
    const fixOut = () => [tool("Bash", { command: "sim run a1 a1" }, "m5", "t5"), result("t5", fixRec.output, false)];
    const laterRun = () => [tool("Bash", { command: "sim run a1 a1" }, "m8", "t8"), result("t8", "さらにあとの出力\n", false)];
    const edit = (m: string, t: string) =>
      tool("Edit", { file_path: FILE, old_string: "<h1>はると<h1>", new_string: "<h1>はると</h1>" }, m, t);

    it("読まずに直し → run（直ったと分かった）→ Read → Edit → run: 読まずに書き直した", () => {
      const lines = [...ran(), fix("m4", "t4"), ...fixOut(), read("m6", "t6"), edit("m7", "t7"), ...laterRun()];
      expect(fixedWithoutRead(lines, [runRec, fixRec], "/w")).toEqual([key]);
    });

    it("Read してから直し → 直ったと分かった run: 読んで直した。Edit での直しも同じ", () => {
      expect(fixedWithoutRead([...ran(), read("m3", "t3"), fix("m4", "t4"), ...fixOut()], [runRec, fixRec], "/w")).toEqual([]);
      expect(fixedWithoutRead([...ran(), read("m3", "t3"), edit("m4", "t4"), ...fixOut()], [runRec, fixRec], "/w")).toEqual([]);
      expect(fixedWithoutRead([...ran(), edit("m4", "t4"), ...fixOut()], [runRec, fixRec], "/w")).toEqual([key]);
    });

    it("拒まれた Write は、直しにも Read の窓にも関係しない（窓は fixed の run で決まる）", () => {
      const denied = [fix("m4", "t4"), result("t4", "Permission denied", true)];
      const lines = [...ran(), read("m3", "t3"), ...denied, ...fixOut()];
      expect(fixedWithoutRead(lines, [runRec, fixRec], "/w")).toEqual([]);
    });

    it("fixed の無い古い記録は、最後の書きかえのあとの run までで見る（今までどおり）", () => {
      const old: CommandRecord = { ...fixRec, fixed: undefined };
      const lines = [...ran(), fix("m4", "t4"), ...fixOut(), read("m6", "t6"), edit("m7", "t7"), ...laterRun()];
      expect(fixedWithoutRead(lines, [runRec, old], "/w")).toEqual([]);
    });
  });

  it("Write・Edit が無くても（Bash で直した）、Read が無ければ読まずに直した。Bash の cat は読んだことにならない", () => {
    const lines = [...ran(), tool("Bash", { command: "cat a1/html" }, "m2", "t2"), tool("Bash", { command: "sed -i s/x/y/ a1/html" }, "m3", "t3")];
    expect(fixedWithoutRead(lines, [runRec], "/w")).toEqual([key]);
  });

  it("css-drop-semicolon: 行の前の部分だけの書き直し（to が from の前置き）でも、Read が無ければ読まずに書き直した。Read があれば読んだ", () => {
    const rec: CommandRecord = {
      ...runRec,
      injected: [{ file: "css", line: 2, key: "css:css-drop-semicolon#0", from: "  color: red;", to: "  color: red" }],
    };
    const w = tool("Write", { file_path: "/w/a1/css", content: "h1 {\n  color: red;\n}\n" }, "m3", "t3");
    expect(fixedWithoutRead([...ran(), w], [rec], "/w")).toEqual([{ assignmentId: "a1", key: "css:css-drop-semicolon#0" }]);
    expect(fixedWithoutRead([...ran(), read("m2", "t2", "/w/a1/css"), w], [rec], "/w")).toEqual([]);
  });

  it("ime: 同じ全角の記号がほかにあっても、Read が無ければ読まずに直した", () => {
    const rec: CommandRecord = { ...runRec, injected: [{ file: "html", line: 2, key: "html:ん<#0", from: "<", to: "＜" }] };
    const w = tool("Write", { file_path: FILE, content: "ん<\n<p>＜</p>" }, "m2", "t2");
    expect(fixedWithoutRead([...ran(), w], [rec], "/w")).toEqual([{ assignmentId: "a1", key: "html:ん<#0" }]);
  });
});
