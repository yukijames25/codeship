import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateFiles } from "@/lib/project/files";
import {
  checkProjectGuide,
  loadProjectGuide,
  loadProjectTemplate,
  ProjectGuideError,
  TEMPLATE_IDS,
  type ProjectGuide,
  type TemplateId,
} from "@/lib/project/templates";
import { loadShiftAnswer } from "../../helpers/shift-answer";

const ORIGINAL_DIR = path.join(process.cwd(), "templates/shift-privacy");
const LIB_FILES = ["crypto.js", "store.js", "supabase-backend.js", "local-backend.js", "rules.js"];
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/;

describe("loadProjectTemplate", () => {
  it.each(TEMPLATE_IDS)("%s は validateFiles を通る", (id: TemplateId) => {
    expect(validateFiles(loadProjectTemplate(id))).toMatchObject({ ok: true });
  });

  it("empty は index.html・style.css・app.js の3つ", () => {
    const files = loadProjectTemplate("empty");
    expect(Object.keys(files).sort()).toEqual(["app.js", "index.html", "style.css"]);
    expect(files["index.html"]).toContain('href="style.css"');
    expect(files["index.html"]).toContain('src="app.js"');
  });

  it("shift は部品とほぼ空の画面だけを持つ（guide.yaml などは入れない）", () => {
    const files = loadProjectTemplate("shift");
    expect(Object.keys(files).sort()).toEqual(
      ["app.js", "config.js", "index.html", "style.css", ...LIB_FILES.map((f) => `lib/${f}`)].sort(),
    );
  });

  it.each(LIB_FILES)("shift の lib/%s は templates/shift-privacy の元と同じ中身", (name) => {
    const files = loadProjectTemplate("shift");
    expect(files[`lib/${name}`]).toBe(fs.readFileSync(path.join(ORIGINAL_DIR, name), "utf8"));
  });

  it("config.js の URL とキーは空", () => {
    const config = loadProjectTemplate("shift")["config.js"];
    expect(config).toContain('export const SUPABASE_URL = "";');
    expect(config).toContain('export const SUPABASE_ANON_KEY = "";');
  });

  it("shift の index.html は骨組みだけ（style.css と、モジュールの app.js を読む）", () => {
    const html = loadProjectTemplate("shift")["index.html"];
    expect(html).toContain("<title>");
    expect(html).toContain('<link rel="stylesheet" href="style.css">');
    expect(html).toContain('<script type="module" src="app.js"></script>');
    expect(html).not.toMatch(/<(input|button|table|section|form)\b/);
  });

  it("shift の app.js は import と、ステップごとの「ここに書く」の目印だけ（完成形は入れない）", () => {
    const app = loadProjectTemplate("shift")["app.js"];
    const guide = loadProjectGuide("shift") as ProjectGuide;
    const code = app
      .split("\n")
      .filter((line) => line.trim() !== "" && !line.trim().startsWith("//"));
    expect(code.length).toBeGreaterThan(0);
    for (const line of code) expect(line).toMatch(/^import \{[^}]*\} from "[^"]+";$/);
    expect(app).toContain('from "./lib/store.js"');
    // ネットから読む supabase-js は、Supabase につなぐステップ（supabase-login）まではコメントのまま（ステップ1〜5はネットなしで動く）
    for (const line of code) expect(line).not.toContain("https://");
    const supabaseImport =
      '// import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";';
    expect(app).toContain(supabaseImport);
    const login = guide.steps.findIndex((s) => s.id === "supabase-login") + 1;
    const marker = app.indexOf(`// ステップ${login}:`);
    expect(marker).toBeGreaterThan(0);
    expect(app.indexOf(supabaseImport)).toBeGreaterThan(marker);
    expect(app.indexOf(supabaseImport)).toBeLessThan(app.indexOf(`// ステップ${login + 1}:`));
    // ステップの数だけ目印がある
    for (let n = 1; n <= guide.steps.length; n++) expect(app).toContain(`// ステップ${n}:`);
  });

  it("shift の app.js の store.js の import の行に、道すじの部品の名前が全部ある（新しく始める人は import を書きかえない）", () => {
    const app = loadProjectTemplate("shift")["app.js"];
    const guide = loadProjectGuide("shift") as ProjectGuide;
    const line = app.split("\n").find((l) => l.startsWith("import {") && l.endsWith('from "./lib/store.js";'));
    expect(line).toBeDefined();
    const names = (line as string)
      .slice((line as string).indexOf("{") + 1, (line as string).indexOf("}"))
      .split(",")
      .map((n) => n.trim());
    const newParts = [
      "getMe",
      "setTrialRole",
      "claimStaff",
      "listPeriods",
      "addPeriod",
      "setPeriodDeadline",
      "addMyShift",
      "listMyShifts",
      "cancelMyShift",
      "getEntryStatus",
      "setWeekdayRequired",
      "setDayRequired",
      "clearDayRequired",
      "listDayBoard",
      "listAllShifts",
      "cutShift",
      "changeShiftTime",
    ];
    for (const name of newParts) expect(names, name).toContain(name);
    for (const step of guide.steps) {
      for (const part of step.parts) {
        if (part.from === "lib/store.js") expect(names, `${step.id}: ${part.name}`).toContain(part.name);
      }
    }
  });

  it("shift の config.js の1行目は、番号でなく「Supabase のステップ」と書く", () => {
    const first = loadProjectTemplate("shift")["config.js"].split("\n")[0];
    expect(first).not.toContain("ステップ6");
    expect(first).toContain("Supabase のステップ");
  });

  it("shift の config.js は、ひな形にない「お試しモード」のボタンが出るとは書かない", () => {
    const config = loadProjectTemplate("shift")["config.js"];
    expect(config).not.toContain("ボタンが出ます");
    expect(config).toContain("お試しモードのボタンは、Supabase のステップで自分で作ります");
  });

  it("shift の道すじは、解説を「N日目」と呼び、もう学んだことを「これから学ぶ」と書かない", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    for (const step of guide.steps) {
      for (const hint of step.hints) {
        expect(hint, step.id).not.toMatch(/day\d/);
        expect(hint, step.id).not.toContain("最後の解説で学びます");
      }
    }
  });

  it("ひな形に本物らしいメールアドレスを書かない", () => {
    for (const id of TEMPLATE_IDS) {
      for (const [name, text] of Object.entries(loadProjectTemplate(id))) {
        expect(text, `${id}/${name}`).not.toMatch(EMAIL_RE);
      }
    }
  });

  it("読むたびに新しいオブジェクトを返す（書きかえても次に影響しない）", () => {
    const a = loadProjectTemplate("empty");
    a["index.html"] = "x";
    expect(loadProjectTemplate("empty")["index.html"]).not.toBe("x");
  });
});

describe("loadProjectGuide", () => {
  const known = () => ({
    assignmentIds: new Set(fs.readdirSync("content/assignments").map((f) => f.replace(/\.yaml$/, ""))),
    lessonIds: new Set(fs.readdirSync("content/lessons").map((f) => f.replace(/\.md$/, ""))),
    files: loadProjectTemplate("shift"),
  });

  it("empty には道すじが無い", () => {
    expect(loadProjectGuide("empty")).toBeNull();
  });

  it("shift の道すじは 16 ステップで、中身の確かめを通る", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    expect(guide.steps.length).toBeGreaterThanOrEqual(5);
    expect(guide.steps.length).toBeLessThanOrEqual(17);
    expect(guide.steps.map((s) => s.id)).toEqual([
      "skeleton",
      "trial-setup",
      "trial-unlock",
      "add-staff",
      "shift-list",
      "roles",
      "who-am-i",
      "periods",
      "my-shifts",
      "everyone-board",
      "cancel-mine",
      "deadline",
      "required",
      "trim",
      "supabase-login",
      "publish",
    ]);
    expect(checkProjectGuide("shift", guide, known())).toEqual([]);
  });

  it("ステップ1〜5は、前と同じ中身（番号の文を名前に直しただけ）", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    const fixture = JSON.parse(fs.readFileSync("tests/fixtures/shift-guide-steps-1-5.json", "utf8"));
    const firstFive = guide.steps.slice(0, 5).map((s) => ({
      id: s.id,
      title: s.title,
      goal: s.goal,
      hints: s.hints,
      parts: s.parts,
      done_check: s.done_check,
    }));
    expect(firstFive).toEqual(fixture);
  });

  it("ステップ6〜14の最初のヒントに、そのステップの部品の名前が全部ある（import の行に足すため）", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    for (const step of guide.steps.slice(5, 14)) {
      expect(step.parts.length, step.id).toBeGreaterThan(0);
      for (const part of step.parts) expect(step.hints[0], `${step.id}: ${part.name}`).toContain(part.name);
      expect(step.hints[0], step.id).toContain("import");
    }
  });

  it("roles のヒントは「部品を新しくする」と、お試しの役が練習用であることを教える", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    const roles = guide.steps.find((s) => s.id === "roles") as ProjectGuide["steps"][number];
    const hints = roles.hints.join("\n");
    expect(hints).toContain("部品を新しくする");
    expect(hints).toContain("お試しの役は練習用です。本番では、サーバーが役を決めます");
  });

  it("Supabase・公開・お試しのステップの文は、ほかのステップを番号（ステップ6・7）で指さない", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    for (const id of ["trial-setup", "supabase-login", "publish"]) {
      const text = JSON.stringify(guide.steps.find((s) => s.id === id));
      expect(text, id).not.toContain("ステップ6");
      expect(text, id).not.toContain("ステップ7");
    }
  });

  it("2回押しを防ぐヒントは、エラーのあとにボタンを戻すところ（try / catch / finally）まで教える", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    const setup = guide.steps.find((s) => s.id === "trial-setup") as ProjectGuide["steps"][number];
    const hints = setup.hints.join("\n");
    expect(hints).toContain("2回押し");
    expect(hints).toContain("disabled");
    for (const word of ["`try`", "`catch`", "`finally`"]) expect(hints).toContain(word);
    expect(setup.done_check.join("\n")).toContain("エラーのあとも、もう一度ボタンを押せる");
    // ログインのステップでも、同じことを思い出させる
    const login = guide.steps.find((s) => s.id === "supabase-login") as ProjectGuide["steps"][number];
    expect(login.hints.join("\n")).toMatch(/2回押し[\s\S]*finally/);
  });

  it("ログインのステップは、config.js が空のあいだ createClient を呼ばないよう注意する", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    const login = guide.steps.find((s) => s.id === "supabase-login") as ProjectGuide["steps"][number];
    expect(login.hints.join("\n")).toMatch(/config\.js` が空のあいだは、`createClient` を呼ばない/);
  });

  it("期間・外す・公開の done_check は、アプリの本当の動き（label の形・名前のえらび直し・期間を消す画面が無い）に合う", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    const checks = (id: string) => (guide.steps.find((s) => s.id === id) as ProjectGuide["steps"][number]).done_check;
    expect(checks("periods").join("\n")).toContain("「1/1(金)〜1/14(木) しめきり 12/25」");
    const trim = checks("trim");
    expect(trim[2]).toContain("同じ名前をえらび直すと");
    const publish = checks("publish").join("\n");
    expect(publish).not.toMatch(/期間を消すか/);
    expect(publish).toContain("メンターに消してもらう");
    expect(publish).toContain("9-e");
    expect(publish).toContain("重なる本物の期間は作れません");
  });

  it("できたと分かることは、プレビューで確かめられる（開発者ツールを使わない）", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    for (const step of guide.steps) {
      for (const check of step.done_check) expect(check, step.id).not.toMatch(/開発者ツール|DevTools/);
    }
  });

  it("道すじに、完成形のコード（関数の定義・イベントの登録）や本物のメールを書かない", () => {
    const text = JSON.stringify(loadProjectGuide("shift"));
    expect(text).not.toMatch(/function\s+\w+\s*\(/);
    expect(text).not.toContain("addEventListener(");
    expect(text).not.toContain("=>");
    expect(text).not.toMatch(EMAIL_RE);
    // 学習者に使わせない書き方も、道すじに書かない
    expect(text).not.toContain("&&");
    expect(text).not.toContain("||");
    expect(text).not.toContain("continue");
    // ヒントのコードは、インラインのバッククォートだけ（``` のブロックを書かない）
    for (const step of (loadProjectGuide("shift") as ProjectGuide).steps) {
      for (const hint of step.hints) expect(hint, step.id).not.toContain("```");
    }
  });

  it("道すじの書き方は、基礎期で習った形だけを使う（const・分割代入・オブジェクトの省略形を出さない）", () => {
    const guide = loadProjectGuide("shift") as ProjectGuide;
    const text = JSON.stringify(guide);
    expect(text).not.toMatch(/\bconst\b/);
    // { staffId, date } のような省略形ではなく、{ staffId: ..., date: ... } と キー: 値 で書く
    for (const step of guide.steps) {
      for (const part of step.parts) expect(part.call, part.name).not.toMatch(/\{\s*\w+\s*,/);
    }
    // 文字列の .length は配列のときしか習っていないので、道すじで説明する
    expect(text).toMatch(/文字（文字列）につけると文字の数/);
  });

  it("形が違う guide.yaml は ProjectGuideError", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guide-"));
    fs.mkdirSync(path.join(dir, "shift"));
    fs.writeFileSync(path.join(dir, "shift", "guide.yaml"), "title: x\nintro: y\nsteps: []\n");
    expect(() => loadProjectGuide("shift", dir)).toThrow(ProjectGuideError);
  });

  describe("checkProjectGuide", () => {
    const step = (over: Partial<ProjectGuide["steps"][number]> = {}): ProjectGuide["steps"][number] => ({
      id: "a",
      title: "t",
      goal: "g",
      hints: ["h"],
      parts: [],
      related: { assignments: [], lessons: [] },
      done_check: ["d"],
      ...over,
    });
    const guide = (...steps: ProjectGuide["steps"]): ProjectGuide => ({ title: "t", intro: "i", steps });

    it("ステップの id の重なりを見つける", () => {
      expect(checkProjectGuide("x", guide(step(), step()), known())).toEqual(["x のステップ a: id が重なっています"]);
    });

    it("無い課題・解説を見つける", () => {
      const errors = checkProjectGuide(
        "x",
        guide(step({ related: { assignments: ["nope-01"], lessons: ["day99"] } })),
        known(),
      );
      expect(errors).toEqual(["x のステップ a: 課題 nope-01 がありません", "x のステップ a: 解説 day99 がありません"]);
    });

    it("ヒントのコードブロックは 2 行まで", () => {
      const ok = step({ hints: ["```js\naddStaff(backend, key, name)\nconst x = 1;\n```"] });
      const ng = step({ hints: ["```js\na();\nb();\nc();\n```"] });
      expect(checkProjectGuide("x", guide(ok), known())).toEqual([]);
      expect(checkProjectGuide("x", guide(ng), known())).toEqual(["x のステップ a: ヒントのコードは 2 行までです"]);
    });

    it("部品のファイルに無い関数を見つける", () => {
      const parts = [
        { name: "addStaff", from: "lib/store.js", call: "c", returns: "r" },
        { name: "removeStaff", from: "lib/store.js", call: "c", returns: "r" },
        { name: "x", from: "lib/none.js", call: "c", returns: "r" },
        { name: "createClient", from: "supabase-js", call: "c", returns: "r" },
      ];
      expect(checkProjectGuide("x", guide(step({ parts })), known())).toEqual([
        "x のステップ a: lib/store.js に removeStaff がありません",
        "x のステップ a: 部品のファイル lib/none.js がありません",
      ]);
    });
  });
});

describe("メンター用の答え（templates/shift-app-answer）", () => {
  const answer = loadShiftAnswer();

  it("validateFiles を通り、lib と config.js はひな形と同じ中身", () => {
    expect(validateFiles(answer)).toMatchObject({ ok: true });
    const template = loadProjectTemplate("shift");
    for (const name of ["config.js", ...LIB_FILES.map((f) => `lib/${f}`)]) {
      expect(answer[name], name).toBe(template[name]);
    }
  });

  it("app.js は store.js の関数で名前を扱い、合言葉を保存しない", () => {
    const app = answer["app.js"];
    expect(app).toMatch(/from "\.\/lib\/store\.js"/);
    for (const fn of ["setupWorkspace", "unlock", "addStaff", "listStaffNames", "addShift"]) {
      expect(app).toContain(`${fn}(`);
    }
    expect(app).toContain('from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm"');
    expect(app).toContain('from "./config.js"');
    // 合言葉や鍵をブラウザに保存したり、送ったりしない
    expect(app).not.toMatch(/\.setItem\s*\(/);
    expect(app).not.toContain("sessionStorage");
    expect(app).not.toContain("document.cookie");
    expect(app).not.toMatch(/fetch\s*\(/);
    // 名前を store.js を通さずに表へ書かない
    expect(app).not.toMatch(/from\(\s*"staff"\s*\)/);
  });

  it("app.js は処理の途中で押されたボタンを無視する（合言葉を決める2回押しで職場が2つできない）", () => {
    const app = answer["app.js"];
    expect(app).toMatch(/async function guarded\([^)]*\) \{\n\s*if \(busy\) return;\n\s*setBusy\(true\);/);
    expect(app).toMatch(/finally \{\n\s*setBusy\(false\);/);
    expect(app).toContain("button.disabled = value;");
    // 時間のかかる処理は、すべて guarded を通す
    const handlers = [
      "onTrial", "onLogin", "onSetup", "onUnlock", "onStaff", "onShift", "onLogout",
      "onTrialRole", "onClaim", "onAddPeriod", "onShowPeriod", "onMyShift", "onCancel",
      "onDeadline", "onWeekdayRequired", "onDayRequired", "onClearDayRequired", "onCut", "onChangeTime",
    ];
    for (const fn of handlers) {
      expect(app, fn).toContain(`function ${fn}()`);
      const body = app.slice(app.indexOf(`function ${fn}()`));
      expect(body.slice(0, body.indexOf("\n}\n")), fn).toContain("return guarded(");
    }
  });

  it("app.js は、わたし・みんな・店長の画面で、新しい部品を呼ぶ", () => {
    const app = answer["app.js"];
    const parts = [
      "getMe", "claimStaff", "addPeriod", "addMyShift", "listMyShifts", "cancelMyShift",
      "getEntryStatus", "listDayBoard", "listAllShifts", "cutShift", "changeShiftTime", "setWeekdayRequired",
    ];
    for (const fn of parts) expect(app, fn).toContain(`${fn}(`);
    // getMe は、シフトの画面をひらく所（openMain）で呼ぶ
    const open = app.slice(app.indexOf("async function openMain()"));
    expect(open.slice(0, open.indexOf("\n}\n"))).toContain("getMe(");
    // しめきりのあとは、入力の欄を hidden で隠す（disabled は2回押し防止が戻してしまう）
    expect(app).toMatch(/el\("entry-box"\)\.hidden = /);
    expect(app).not.toMatch(/el\("entry-box"\)\.disabled/);
  });

  it("app.js は、import した名前と同じ名前を宣言しない（has already been declared で止まる）", () => {
    const app = answer["app.js"];
    const imported: string[] = [];
    for (const m of app.matchAll(/^import \{([^}]*)\} from "[^"]+";$/gm)) {
      for (const part of m[1].split(",")) {
        const name = part.trim().split(/\s+as\s+/).pop() ?? "";
        if (name !== "") imported.push(name);
      }
    }
    expect(imported).toContain("getMe");
    expect(imported).toContain("listDayBoard");
    for (const name of imported) {
      expect(app, name).not.toMatch(new RegExp(`\\b(function|const|let|var)\\s+${name}\\b`));
    }
  });

  it("index.html の時間の欄は、すべて30分きざみ（step=\"1800\"）", () => {
    const html = answer["index.html"];
    const times = html.match(/<input[^>]*type="time"[^>]*>/g) ?? [];
    expect(times.length).toBe(6);
    for (const input of times) expect(input).toContain('step="1800"');
    for (const id of [
      "tab-me", "tab-all", "tab-manager", "me-section", "all-section", "manager-section",
      "trial-row", "trial-role", "trial-role-button", "period-select", "period-button", "period-empty",
      "claim-box", "claim-select", "claim-button", "claim-empty", "entry-status", "entry-box",
      "my-date", "my-start", "my-end", "my-button", "my-list", "my-empty", "cancel-select", "cancel-button",
      "board-table", "period-start", "period-end", "period-deadline", "period-add-button",
      "deadline-date", "deadline-button", "weekday-select", "weekday-required", "weekday-button",
      "day-date", "day-required", "day-button", "day-clear-button", "trim-select", "cut-button",
      "trim-start", "trim-end", "time-button",
      "staff-name", "staff-button", "shift-staff", "shift-date", "shift-start", "shift-end", "shift-button", "shift-table",
    ]) {
      expect(html, id).toContain(`id="${id}"`);
    }
    expect(html).toContain('<option value="manager">');
    expect(html).toContain('<option value="member">');
  });

  it("app.js は毎回同じ職場（いちばん古いもの）をひらく", () => {
    const app = answer["app.js"];
    const fn = app.slice(app.indexOf("async function findWorkspaceId()"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    expect(body).toContain('.from("workspaces")');
    expect(body).toContain('.order("created_at", { ascending: true })');
    expect(body).toContain(".limit(1)");
  });

  it("本物らしいメールアドレスを書かない", () => {
    for (const [name, text] of Object.entries(answer)) expect(text, name).not.toMatch(EMAIL_RE);
  });
});
