import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { runCommand, type SimDeps, type SimRun } from "../../../scripts/sim/app";
import { loadSimContent } from "../../../scripts/sim/content";
import {
  IME_PERSONA,
  IME_TARGETS,
  injectImeMistakes,
  mistakeSeed,
  type InjectedMistake,
} from "../../../scripts/sim/inject";
import { readJsonl, readState } from "../../../scripts/sim/state";
import { EMPTY_RUN_RESULT } from "../../../src/lib/runner/srcdoc";

// ime のペルソナに、日本語入力のままのまちがい（日本語のすぐあとの全角の記号）を道具で入れる

const empty = { injected: [], fixed: [] };
const files = (p: Partial<{ html: string; css: string; js: string }>) => ({ html: "", css: "", js: "", ...p });

/** 日本語のすぐあとに、変える対象の記号がたくさん来る文 */
const MANY = Array.from({ length: 40 }, (_, i) => `<p>あ${i}</p><p>ご</p>`).join("\n");

describe("injectImeMistakes", () => {
  it("同じ種なら同じ結果になる", () => {
    const a = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "x", 1), empty);
    const b = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "x", 1), empty);
    expect(a).toEqual(b);
    expect(a.injected.length).toBeGreaterThan(0);
  });

  it("場所ごとに 1/2 なので、全部は変えない。種が変われば結果も変わる", () => {
    const a = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "x", 1), empty);
    const b = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "x", 2), empty);
    const c = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "y", 1), empty);
    // 候補は「ご<」が 40 か所（「0<」などは日本語のあとでない）
    expect(a.injected.length).toBeGreaterThan(5);
    expect(a.injected.length).toBeLessThan(35);
    expect(b.files.html).not.toBe(a.files.html);
    expect(c.files.html).not.toBe(a.files.html);
  });

  it("日本語のすぐあとの記号だけを、対応する全角にする", () => {
    const src = [
      'console.log("ミケ");',
      "let a = 1; // コメント: x",
      "<p>海 です</p>",
      "h1 { color: red; } /* 赤{ */",
      "。(、)「;」:",
    ].join("\n");
    // 全部変える種を探す（場所が少ないので、すぐ見つかる）
    const all = (n: number) => injectImeMistakes(files({ js: src }), mistakeSeed(IME_PERSONA, "all", n), empty);
    const candidates = 9;
    let r = all(1);
    for (let n = 2; r.injected.length < candidates; n++) r = all(n);
    expect(r.files.js).toBe(
      [
        'console.log("ミケ”);',
        "let a = 1; // コメント： x",
        "<p>海　です＜/p>",
        "h1 { color: red; } /* 赤｛ */",
        "。（、）「；」：",
      ].join("\n"),
    );
    expect(r.injected.map((m) => `${m.from}${m.to}`).sort()).toEqual(
      ['"”', ":：", " \u3000", "<＜", "{｛", "(（", ")）", ";；", ":："].sort(),
    );
  });

  it("対応表は ( ) ; : \" / < > { } と半角スペース", () => {
    expect(Object.keys(IME_TARGETS).sort()).toEqual([" ", '"', "(", ")", "/", ":", ";", "<", ">", "{", "}"].sort());
    expect(IME_TARGETS[" "]).toBe("　");
    expect(IME_TARGETS['"']).toBe("”");
  });

  it("入れた全角のあとは、日本語のあととみなさない（二度かけても変わらない）", () => {
    const seed = mistakeSeed(IME_PERSONA, "x", 1);
    const once = injectImeMistakes(files({ html: MANY, js: "a = 'あ  ';" }), seed, empty);
    const memory = { injected: once.injected.map((m) => m.key), fixed: [] };
    const twice = injectImeMistakes(once.files, seed, memory);
    expect(twice.files).toEqual(once.files);
    expect(twice.injected).toEqual([]);
    expect(twice.fixed).toEqual([]);
  });

  it("学習者が半角に直した場所は、もう変えない（種が変わっても）", () => {
    const src = files({ html: MANY });
    const first = injectImeMistakes(src, mistakeSeed(IME_PERSONA, "x", 1), empty);
    const memory = { injected: first.injected.map((m) => m.key), fixed: [] as string[] };
    // 学習者が全部直して、半角に戻した
    const again = injectImeMistakes(src, mistakeSeed(IME_PERSONA, "x", 2), memory);
    expect(again.fixed.sort()).toEqual([...memory.injected].sort());
    const fixedKeys = new Set(again.fixed);
    expect(again.injected.filter((m) => fixedKeys.has(m.key))).toEqual([]);
    // 次の回も、直した場所は変えない
    const third = injectImeMistakes(src, mistakeSeed(IME_PERSONA, "x", 3), { injected: [], fixed: again.fixed });
    expect(third.injected.filter((m) => fixedKeys.has(m.key))).toEqual([]);
  });

  it("日本語が無ければ何も変えない", () => {
    const src = files({ html: "<h1>Hello</h1>", css: "h1 { color: red; }", js: 'console.log("a");' });
    const r = injectImeMistakes(src, mistakeSeed(IME_PERSONA, "x", 1), empty);
    expect(r.files).toEqual(src);
    expect(r.injected).toEqual([]);
  });
});

// sim run・submit からの使われ方

const FIXTURE_ROOT = fileURLToPath(new URL("./fixtures", import.meta.url));
const content = loadSimContent(FIXTURE_ROOT);
const ID = "fx-01-heading";
const HTML = Array.from({ length: 12 }, (_, i) => `<h1>見出し${i}</h1>\n<p>こんにちは (${i}) です</p>`).join("\n");
const CSS = "/* 色: 赤 */\nh1 { color: red; }";
const JS = 'console.log("ねこ");';

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function setup(persona: string | null) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sim-inject-"));
  tmpDirs.push(root);
  const work = path.join(root, "work");
  const dir = path.join(work, ID);
  fs.mkdirSync(dir, { recursive: true });
  const write = (f: { html: string; css: string; js: string }) => {
    for (const k of ["html", "css", "js"] as const) fs.writeFileSync(path.join(dir, k), f[k]);
  };
  write({ html: HTML, css: CSS, js: JS });
  fs.writeFileSync(path.join(dir, "reflection.txt"), "考察: です。");
  const seen: { html: string; css: string; js: string }[] = [];
  const run: SimRun = async (f) => {
    seen.push({ html: f.html, css: f.css, js: f.js });
    return { ...EMPTY_RUN_RESULT };
  };
  const deps: SimDeps = {
    content,
    stateDir: path.join(root, "sim-runs", "r", persona ?? "manual"),
    callerCwd: work,
    workDir: work,
    persona,
    now: () => new Date("2026-12-04T03:00:00Z"),
    withRunner: (fn) => fn(run),
  };
  const read = () => ({
    html: fs.readFileSync(path.join(dir, "html"), "utf8"),
    css: fs.readFileSync(path.join(dir, "css"), "utf8"),
    js: fs.readFileSync(path.join(dir, "js"), "utf8"),
    reflection: fs.readFileSync(path.join(dir, "reflection.txt"), "utf8"),
  });
  const commands = () =>
    readJsonl<{ argv: string[]; exitCode: number; injected?: InjectedMistake[] }>(
      path.join(deps.stateDir, "commands.jsonl"),
    );
  const sim = (...argv: string[]) => runCommand(argv, deps);
  return { deps, dir, seen, read, write, commands, sim };
}

describe("sim run・submit（ime）", () => {
  it("run の前にファイルを変えて書き戻し、変えた中身で動かし、commands.jsonl に残す", async () => {
    const h = setup(IME_PERSONA);
    const r = await h.sim("run", ID, ID);
    expect(r.exitCode).toBe(0);
    const now = h.read();
    expect(now.html).not.toBe(HTML);
    expect(now.reflection).toBe("考察: です。");
    expect(h.seen[0]).toEqual({ html: now.html, css: now.css, js: now.js });
    const [rec] = h.commands();
    expect(rec.injected!.length).toBeGreaterThan(0);
    expect(rec.injected!.every((m) => m.to === IME_TARGETS[m.from])).toBe(true);
    expect(readState(h.deps.stateDir).imeMistakes[ID].injected).toEqual(rec.injected!.map((m) => m.key));
  });

  it("run のあとの submit は断られず、何も足さない（関所で行き止まりにならない）", async () => {
    const h = setup(IME_PERSONA);
    await h.sim("run", ID, ID);
    const afterRun = h.read();
    const s = await h.sim("submit", ID, ID);
    expect(s.exitCode).toBe(0);
    expect(h.read()).toEqual(afterRun);
    expect(h.commands()[1].injected).toBeUndefined();
  });

  it("run をせずに submit すると、まちがいを入れたうえで関所の文を出し、そのあと run・submit で進める", async () => {
    const h = setup(IME_PERSONA);
    const s = await h.sim("submit", ID, ID);
    expect(s.exitCode).toBe(1);
    expect(s.output).toContain(`sim run ${ID} ${ID}`);
    expect(h.commands()[0].injected!.length).toBeGreaterThan(0);
    expect((await h.sim("run", ID, ID)).exitCode).toBe(0);
    expect((await h.sim("submit", ID, ID)).exitCode).toBe(0);
  });

  it("学習者が直した場所は、次の提出の回でも戻らない", async () => {
    const h = setup(IME_PERSONA);
    await h.sim("run", ID, ID);
    const first = h.commands()[0].injected!;
    await h.sim("submit", ID, ID);
    // 学習者が全部半角に直す
    h.write({ html: HTML, css: CSS, js: JS });
    await h.sim("run", ID, ID);
    const state = readState(h.deps.stateDir).imeMistakes[ID];
    expect([...state.fixed].sort()).toEqual(first.map((m) => m.key).sort());
    const second = h.commands()[2].injected ?? [];
    const fixed = new Set(state.fixed);
    expect(second.filter((m) => fixed.has(m.key))).toEqual([]);
    expect((await h.sim("submit", ID, ID)).exitCode).toBe(0);
  });

  it("同じ課題の3回目の提出からは、何も変えない", async () => {
    const h = setup(IME_PERSONA);
    for (let i = 0; i < 2; i++) {
      h.write({ html: HTML, css: CSS, js: JS });
      await h.sim("run", ID, ID);
      expect((await h.sim("submit", ID, ID)).exitCode).toBe(0);
    }
    h.write({ html: HTML, css: CSS, js: JS });
    await h.sim("run", ID, ID);
    expect(h.read().html).toBe(HTML);
    expect((await h.sim("submit", ID, ID)).exitCode).toBe(0);
    expect(h.read().html).toBe(HTML);
    expect(h.commands().slice(-2).map((c) => c.injected)).toEqual([undefined, undefined]);
  });

  for (const persona of [null, "skimmer", "literal"]) {
    it(`ime 以外（${persona ?? "SIM_PERSONA なし"}）では、ファイルを1バイトも変えない`, async () => {
      const h = setup(persona);
      const before = h.read();
      await h.sim("run", ID, ID);
      await h.sim("submit", ID, ID);
      expect(h.read()).toEqual(before);
      expect(h.seen.every((f) => f.html === HTML && f.css === CSS && f.js === JS)).toBe(true);
      expect(h.commands().every((c) => c.injected === undefined)).toBe(true);
      expect(readState(h.deps.stateDir).imeMistakes).toEqual({});
    });
  }
});
