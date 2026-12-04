import { describe, expect, it } from "vitest";
import { noticeSuspicions, reflectionsBeforeRun, reflectionsWithRun } from "../../../scripts/sim/transcript-checks";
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

describe("reflectionsBeforeRun", () => {
  const { use: tool, result } = transcriptLines();
  const ran = () => [tool("Bash", { command: "sim run a1 a1" }, "m2", "t2"), result("t2", "出力\n", false)];

  it("reflection.txt を、その課題の最初の sim run より前に書いたら印", () => {
    const lines = [tool("Write", { file_path: "a1/reflection.txt", content: "押すと…" }, "m1", "t1"), ...ran()];
    expect(reflectionsBeforeRun(lines, "/w")).toEqual(["a1"]);
  });

  it("run のあとに書いたなら印なし", () => {
    const lines = [...ran(), tool("Write", { file_path: "a1/reflection.txt", content: "押すと…" }, "m3", "t3")];
    expect(reflectionsBeforeRun(lines, "/w")).toEqual([]);
  });

  it("空の Write・空の Edit は数えない。中身のある Edit は数える", () => {
    const empty = [
      tool("Write", { file_path: "a1/reflection.txt", content: " \n" }, "m1", "t1"),
      tool("Edit", { file_path: "a1/reflection.txt", old_string: "", new_string: "  " }, "m3", "t3"),
      ...ran(),
    ];
    expect(reflectionsBeforeRun(empty, "/w")).toEqual([]);
    const edit = [tool("Edit", { file_path: "/w/a1/reflection.txt", old_string: "", new_string: "考え" }, "m1", "t1"), ...ran()];
    expect(reflectionsBeforeRun(edit, "/w")).toEqual(["a1"]);
  });

  it("run が無ければフォルダの名前が課題 id。出た順で、重ねない", () => {
    const lines = [
      tool("Write", { file_path: "b2/reflection.txt", content: "x" }, "m1", "t1"),
      tool("Write", { file_path: "a1/reflection.txt", content: "y" }, "m3", "t3"),
      tool("Edit", { file_path: "b2/reflection.txt", old_string: "x", new_string: "z" }, "m4", "t4"),
    ];
    expect(reflectionsBeforeRun(lines, "/w")).toEqual(["b2", "a1"]);
  });

  it("run の dir がちがう課題の run は、その課題の run にならない", () => {
    const lines = [
      tool("Bash", { command: "sim run a1 a1" }, "m1", "t1"),
      tool("Write", { file_path: "a2/reflection.txt", content: "x" }, "m2", "t2"),
    ];
    expect(reflectionsBeforeRun(lines, "/w")).toEqual(["a2"]);
  });
});

describe("reflectionsWithRun", () => {
  const { use: tool, result } = transcriptLines();
  const write = (file: string, content: string, m: string, t: string) => tool("Write", { file_path: file, content }, m, t);

  it("sim run と同じ message.id の reflection.txt の Write・Edit を、課題ごとに数える（前後どちらの順でも）", () => {
    const lines = [
      tool("Bash", { command: "sim run a1 a1" }, "m1", "t1"),
      write("a1/reflection.txt", "押すと…", "m1", "t2"),
      tool("Edit", { file_path: "/w/b2/reflection.txt", old_string: "", new_string: "考え" }, "m2", "t3"),
      tool("Bash", { command: "sim run b2 b2" }, "m2", "t4"),
    ];
    expect(reflectionsWithRun(lines, "/w")).toEqual(["a1", "b2"]);
  });

  it("run の結果を読んだあとの別の発言なら数えない", () => {
    const lines = [
      tool("Bash", { command: "sim run a1 a1" }, "m1", "t1"),
      result("t1", "出力\n", false),
      write("a1/reflection.txt", "押すと…", "m2", "t2"),
    ];
    expect(reflectionsWithRun(lines, "/w")).toEqual([]);
  });

  it("別の課題の run と同じ発言なら、その課題の考察にならない。空の中身・許可で断られた Write・sim が断った run も数えない", () => {
    const other = [tool("Bash", { command: "sim run a1 a1" }, "m1", "t1"), write("a2/reflection.txt", "x", "m1", "t2")];
    expect(reflectionsWithRun(other, "/w")).toEqual([]);
    const empty = [tool("Bash", { command: "sim run a1 a1" }, "m1", "t1"), write("a1/reflection.txt", " \n", "m1", "t2")];
    expect(reflectionsWithRun(empty, "/w")).toEqual([]);
    const denied = [
      tool("Bash", { command: "sim run a1 a1" }, "m1", "t1"),
      write("a1/reflection.txt", "x", "m1", "t2"),
      result("t2", "Permission to use Write has been denied", true),
    ];
    expect(reflectionsWithRun(denied, "/w")).toEqual([]);
    const refused = [
      tool("Bash", { command: "sim run a1 a1" }, "m1", "t1"),
      result("t1", SAME_TURN_MESSAGE, false),
      write("a1/reflection.txt", "x", "m1", "t2"),
    ];
    expect(reflectionsWithRun(refused, "/w")).toEqual([]);
  });
});
