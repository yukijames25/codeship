import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  filesReducer,
  initialFilesState,
  languageOf,
  sortedPaths,
  type FilesState,
} from "@/app/development/project/files-reducer";
import { createProjectSync, type DraftSaveResult, type SyncStatus } from "@/app/development/project/project-sync";
import { GuidePanel, joinJapaneseLines, partSource } from "@/app/development/project/guide-panel";
import { MissingFiles } from "@/app/development/project/preview-pane";
import {
  HINT_UNREAD_LABEL,
  LIB_REFRESH_HELP,
  LIB_REFRESHED_TEXT,
  LibRefreshView,
  MobileTabButton,
  ProjectEditor,
  runLibRefresh,
  UNPUBLISH_CONFIRM_TEXT,
  removeConfirmText,
  restoreConfirmText,
  type ProjectActions,
} from "@/app/development/project/project-editor";
import { guideTemplateOf, relatedTitlesFor } from "@/lib/project/guide-links";
import { loadProjectGuide, type ProjectGuide } from "@/lib/project/templates";
import { COPY_FAILED_TEXT, PublishPanelView, copyUrl } from "@/app/development/project/publish-panel";
import { VersionListView } from "@/app/development/project/version-list";
import { PROJECT_MAX_FILES } from "@/config/limits";
import type { ProjectFiles } from "@/lib/project/files";
import { PROJECT_DRAFT_CONFLICT } from "@/lib/project/messages";

const base: ProjectFiles = { "index.html": "<p>hi</p>", "style.css": "p{}" };

function state(files: ProjectFiles = base): FilesState {
  return initialFilesState(files);
}

describe("filesReducer", () => {
  it("最初は index.html を開く。一覧は index.html が先頭で、あとは名前順", () => {
    const s = state({ "z.js": "", "lib/a.js": "", "index.html": "", "a.css": "" });
    expect(s.active).toBe("index.html");
    expect(sortedPaths(s.files)).toEqual(["index.html", "a.css", "lib/a.js", "z.js"]);
  });

  it("ファイルを足すと、空の中身で足してそれを開く（前後の空白は取る）", () => {
    const s = filesReducer(state(), { type: "add", path: " lib/crypto.js " });
    expect(s.files["lib/crypto.js"]).toBe("");
    expect(s.active).toBe("lib/crypto.js");
    expect(s.error).toBeNull();
  });

  it("使えない名前・同じ名前・数の上限は断り、中身は変えない", () => {
    const start = state();
    for (const bad of ["", "a.txt", "a/b/c.js", "../a.js", "a b.js", "dir.x/a.js"]) {
      const s = filesReducer(start, { type: "add", path: bad });
      expect(s.files).toBe(start.files);
      expect(s.error).toMatch(/使えません|名前を入れてください/);
    }
    const dup = filesReducer(start, { type: "add", path: "style.css" });
    expect(dup.files).toBe(start.files);
    expect(dup.error).toBe("「style.css」はもうあります。");

    const many: ProjectFiles = { "index.html": "" };
    for (let i = 1; i < PROJECT_MAX_FILES; i++) many[`f${i}.js`] = "";
    const full = filesReducer(state(many), { type: "add", path: "extra.js" });
    expect(Object.keys(full.files)).toHaveLength(PROJECT_MAX_FILES);
    expect(full.error).toBe(`ファイルは ${PROJECT_MAX_FILES} 個までです。`);
  });

  it("名前を変えると中身はそのままで、開いていればそれを開いたまま", () => {
    const opened = filesReducer(state(), { type: "select", path: "style.css" });
    const s = filesReducer(opened, { type: "rename", from: "style.css", to: "css/main.css" });
    expect(s.files).toEqual({ "index.html": "<p>hi</p>", "css/main.css": "p{}" });
    expect(s.active).toBe("css/main.css");
  });

  it("index.html は名前を変えられず、消せない", () => {
    const r = filesReducer(state(), { type: "rename", from: "index.html", to: "home.html" });
    expect(r.files).toEqual(base);
    expect(r.error).toBe("index.html は名前を変えられません。");
    const d = filesReducer(state(), { type: "remove", path: "index.html" });
    expect(d.files).toEqual(base);
    expect(d.error).toBe("index.html は消せません。");
  });

  it("改名先が使えない・もうある名前なら断る", () => {
    const s = filesReducer(state({ ...base, "a.js": "" }), { type: "rename", from: "a.js", to: "style.css" });
    expect(s.files["a.js"]).toBe("");
    expect(s.error).toBe("「style.css」はもうあります。");
    const bad = filesReducer(state({ ...base, "a.js": "" }), { type: "rename", from: "a.js", to: "a.py" });
    expect(bad.files["a.js"]).toBe("");
    expect(bad.error).toMatch(/使えません/);
  });

  it("消すと一覧から外れ、開いていたなら index.html を開く", () => {
    const opened = filesReducer(state(), { type: "select", path: "style.css" });
    const s = filesReducer(opened, { type: "remove", path: "style.css" });
    expect(s.files).toEqual({ "index.html": "<p>hi</p>" });
    expect(s.active).toBe("index.html");
  });

  it("書きかえ・入れかえ（版に戻す）", () => {
    const e = filesReducer(state(), { type: "edit", path: "style.css", content: "p{color:red}" });
    expect(e.files["style.css"]).toBe("p{color:red}");
    // 無いファイルへの書きかえは無視する
    expect(filesReducer(e, { type: "edit", path: "nope.js", content: "x" })).toBe(e);
    const opened = filesReducer(e, { type: "select", path: "style.css" });
    const r = filesReducer(opened, { type: "replace", files: { "index.html": "old" } });
    expect(r.files).toEqual({ "index.html": "old" });
    // 開いていたファイルが無くなったら index.html
    expect(r.active).toBe("index.html");
  });

  it("clearError で前の名前のエラーを消す（中身は変えない）", () => {
    const bad = filesReducer(state(), { type: "add", path: "../x.js" });
    expect(bad.error).not.toBeNull();
    const cleared = filesReducer(bad, { type: "clearError" });
    expect(cleared.error).toBeNull();
    expect(cleared.files).toBe(bad.files);
    // エラーが無ければ同じ状態を返す（再描画しない）
    expect(filesReducer(cleared, { type: "clearError" })).toBe(cleared);
  });

  it("拡張子からエディタの言語を決める", () => {
    expect(languageOf("index.html")).toBe("html");
    expect(languageOf("css/a.css")).toBe("css");
    expect(languageOf("lib/a.js")).toBe("js");
  });
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const T0 = "2026-12-09T00:00:00.000Z";
const T1 = "2026-12-09T00:00:01.000Z";
const T2 = "2026-12-09T00:00:02.000Z";
const T3 = "2026-12-09T00:00:03.000Z";
const CONFLICT: DraftSaveResult = { ok: false, message: PROJECT_DRAFT_CONFLICT };
const f = (html: string): ProjectFiles => ({ "index.html": html });

function setup() {
  const calls: { files: ProjectFiles; base: string; d: ReturnType<typeof deferred<DraftSaveResult>> }[] = [];
  const statuses: SyncStatus[] = [];
  const sync = createProjectSync({
    files: f("start"),
    updatedAt: T0,
    delayMs: 1000,
    retryMs: 5000,
    saveDraft: (files, baseUpdatedAt) => {
      const d = deferred<DraftSaveResult>();
      calls.push({ files, base: baseUpdatedAt, d });
      return d.promise;
    },
    onStatus: (s) => statuses.push(s),
  });
  return { sync, calls, statuses, last: () => statuses[statuses.length - 1] };
}

describe("createProjectSync（書きかけの自動保存）", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("入力が止まって 1 秒後に保存し、返った updatedAt を次の基準にする", async () => {
    const { sync, calls, last } = setup();
    sync.change(f("a"));
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(0);
    sync.change(f("ab"));
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].files).toEqual(f("ab"));
    expect(calls[0].base).toBe(T0);
    calls[0].d.resolve({ ok: true, updatedAt: T1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toEqual({ kind: "saved", at: T1 });
    expect(sync.base()).toBe(T1);
    expect(sync.hasUnsaved()).toBe(false);

    sync.change(f("abc"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls[1].base).toBe(T1);
  });

  it("保存中に入力が進んだら、1つずつ送り、終わったあと最新の中身で保存し直す", async () => {
    const { sync, calls } = setup();
    sync.change(f("a"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
    sync.change(f("ab"));
    await vi.advanceTimersByTimeAsync(1000);
    // 前の保存が終わるまで次は送らない
    expect(calls).toHaveLength(1);
    expect(sync.hasUnsaved()).toBe(true);
    calls[0].d.resolve({ ok: true, updatedAt: T1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(2);
    expect(calls[1].files).toEqual(f("ab"));
    expect(calls[1].base).toBe(T1);
    calls[1].d.resolve({ ok: true, updatedAt: T2 });
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.hasUnsaved()).toBe(false);
  });

  it("版の保存が先に書いて自動保存が断られたら、読みこみ直しを出さず、新しい基準で最新の中身を送り直す", async () => {
    const { sync, calls, statuses } = setup();
    sync.change(f("a"));
    // 版を保存する（a）。その結果を待つあいだに入力が進み、自動保存（ab）が古い基準で送られる
    const op = deferred<{ ok: true; versionId: string; updatedAt: string }>();
    const sent: { files: ProjectFiles; base: string }[] = [];
    const opDone = sync.runOp((files, baseUpdatedAt) => {
      sent.push({ files, base: baseUpdatedAt });
      return op.promise;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent[0]).toEqual({ files: f("a"), base: T0 });
    sync.change(f("ab"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
    expect(calls[0].base).toBe(T0);
    op.resolve({ ok: true, versionId: "v1", updatedAt: T2 });
    await opDone;
    sync.change(f("abc"));
    // 自動保存（ab）はサーバーで版の保存より後に届き、基準が古いので断られる
    calls[0].d.resolve(CONFLICT);
    await vi.advanceTimersByTimeAsync(0);
    expect(statuses.some((s) => s.kind === "conflict")).toBe(false);
    expect(sync.inConflict()).toBe(false);
    expect(calls).toHaveLength(2);
    expect(calls[1].files).toEqual(f("abc"));
    expect(calls[1].base).toBe(T2);
    calls[1].d.resolve({ ok: true, updatedAt: T3 });
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.base()).toBe(T3);
    expect(sync.hasUnsaved()).toBe(false);
  });

  it("版の保存が今の中身をすべて書いていれば、断られた自動保存は送り直さない", async () => {
    const { sync, calls, last } = setup();
    sync.change(f("a"));
    const op = deferred<{ ok: true; versionId: string; updatedAt: string }>();
    const opDone = sync.runOp(() => op.promise);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
    op.resolve({ ok: true, versionId: "v1", updatedAt: T2 });
    await opDone;
    calls[0].d.resolve(CONFLICT);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
    expect(sync.inConflict()).toBe(false);
    expect(sync.hasUnsaved()).toBe(false);
    expect(last()).toEqual({ kind: "saved", at: T2 });
  });

  it("公開の結果より先に断りが届いても、公開が終わるのを待ってから見分ける", async () => {
    const { sync, calls } = setup();
    const op = deferred<{ ok: true; url: string; versionId: string; updatedAt: string }>();
    const opDone = sync.runOp(() => op.promise);
    sync.change(f("a"));
    await vi.advanceTimersByTimeAsync(1000);
    sync.change(f("ab"));
    calls[0].d.resolve(CONFLICT);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.inConflict()).toBe(false);
    op.resolve({ ok: true, url: "https://pub.example/p/x/", versionId: "v1", updatedAt: T2 });
    await opDone;
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.inConflict()).toBe(false);
    expect(calls).toHaveLength(2);
    expect(calls[1].files).toEqual(f("ab"));
    expect(calls[1].base).toBe(T2);
  });

  it("この画面が何もしていないのに断られたら衝突にし、以後は保存しない", async () => {
    const { sync, calls, last } = setup();
    sync.change(f("a"));
    await vi.advanceTimersByTimeAsync(1000);
    calls[0].d.resolve(CONFLICT);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.inConflict()).toBe(true);
    expect(last()).toEqual({ kind: "conflict", message: PROJECT_DRAFT_CONFLICT });
    sync.change(f("ab"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toHaveLength(1);
    // 版の保存・公開も古い中身で上書きしないよう断る
    const op = vi.fn(async () => ({ ok: true as const, versionId: "v", updatedAt: T2 }));
    expect(await sync.runOp(op)).toEqual({ ok: false, message: PROJECT_DRAFT_CONFLICT });
    expect(op).not.toHaveBeenCalled();
  });

  it("版に戻すと中身を入れかえ、保存済みになる。次の入力は戻した版の基準で保存する", async () => {
    const { sync, calls } = setup();
    sync.change(f("a"));
    const r = await sync.runOp(async () => ({ ok: true as const, versionId: "v", files: f("old"), updatedAt: T2 }));
    expect(r.ok).toBe(true);
    expect(sync.latest()).toEqual(f("old"));
    expect(sync.hasUnsaved()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(0);
    sync.change(f("old2"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls[0]).toMatchObject({ files: f("old2"), base: T2 });
  });

  it("遅れて届いた古い成功で、基準を古い時刻に戻さない", async () => {
    const { sync, calls } = setup();
    const op = deferred<{ ok: true; versionId: string; updatedAt: string }>();
    const opDone = sync.runOp(() => op.promise);
    sync.change(f("a"));
    await vi.advanceTimersByTimeAsync(1000);
    op.resolve({ ok: true, versionId: "v", updatedAt: T2 });
    await opDone;
    calls[0].d.resolve({ ok: true, updatedAt: T1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.base()).toBe(T2);
  });

  it("ほかの失敗は文言を出し、5 秒後に1回だけ送り直す", async () => {
    const { sync, calls, last } = setup();
    sync.change(f("a"));
    await vi.advanceTimersByTimeAsync(1000);
    calls[0].d.resolve({ ok: false, message: "保存できませんでした。時間をおいてもう一度お試しください" });
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toEqual({ kind: "error", message: "保存できませんでした。時間をおいてもう一度お試しください" });
    expect(sync.hasUnsaved()).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(2);
    calls[1].d.resolve({ ok: false, message: "x" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(2);
  });

  it("操作には今の基準を渡す。操作が「別の画面で変わりました」と断られたら衝突にし、以後は保存しない", async () => {
    const { sync, calls, last } = setup();
    sync.change(f("a"));
    const bases: string[] = [];
    const r = await sync.runOp(async (_files, baseUpdatedAt) => {
      bases.push(baseUpdatedAt);
      return { ok: false as const, message: PROJECT_DRAFT_CONFLICT };
    });
    expect(bases).toEqual([T0]);
    expect(r).toEqual({ ok: false, message: PROJECT_DRAFT_CONFLICT });
    expect(sync.inConflict()).toBe(true);
    expect(last()).toEqual({ kind: "conflict", message: PROJECT_DRAFT_CONFLICT });
    // 書きかけの自動保存も止める（古い中身で上書きしない）
    await vi.advanceTimersByTimeAsync(10_000);
    sync.change(f("ab"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toHaveLength(0);
  });

  it("自動保存の結果を待ってから操作を送り、その結果の updatedAt を基準として渡す", async () => {
    const { sync, calls } = setup();
    sync.change(f("a"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
    const bases: string[] = [];
    const opDone = sync.runOp(async (_files, baseUpdatedAt) => {
      bases.push(baseUpdatedAt);
      return { ok: true as const, versionId: "v", updatedAt: T2 };
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(bases).toEqual([]);
    calls[0].d.resolve({ ok: true, updatedAt: T1 });
    expect((await opDone).ok).toBe(true);
    expect(bases).toEqual([T1]);
    expect(sync.base()).toBe(T2);
  });

  it("自動保存が衝突したら、待っていた操作は送らずに断る", async () => {
    const { sync, calls } = setup();
    sync.change(f("a"));
    await vi.advanceTimersByTimeAsync(1000);
    const op = vi.fn(async () => ({ ok: true as const, versionId: "v", updatedAt: T2 }));
    const opDone = sync.runOp(op);
    calls[0].d.resolve(CONFLICT);
    expect(await opDone).toEqual({ ok: false, message: PROJECT_DRAFT_CONFLICT });
    expect(op).not.toHaveBeenCalled();
    expect(sync.inConflict()).toBe(true);
  });

  it("失敗でも updatedAt が返れば（書きかけは書けた）、それを基準にし、衝突にしない", async () => {
    const { sync, calls, statuses } = setup();
    sync.change(f("a"));
    const r = await sync.runOp(async () => ({
      ok: false as const,
      message: "公開できませんでした。時間をおいてもう一度お試しください",
      updatedAt: T2,
    }));
    expect(r.ok).toBe(false);
    expect(sync.base()).toBe(T2);
    // 書きかけが画面の中身と同じになるよう、新しい基準で送り直す
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ files: f("a"), base: T2 });
    calls[0].d.resolve({ ok: true, updatedAt: T3 });
    await vi.advanceTimersByTimeAsync(0);
    expect(statuses.some((s) => s.kind === "conflict")).toBe(false);
    expect(sync.hasUnsaved()).toBe(false);
  });

  it("settle は未送信を送り、終わるまで待つ", async () => {
    const { sync, calls } = setup();
    sync.change(f("a"));
    const settled = sync.settle();
    expect(calls).toHaveLength(1);
    calls[0].d.resolve({ ok: true, updatedAt: T1 });
    expect(await settled).toBe(true);
  });
});

const guide: ProjectGuide = {
  title: "作り方の道すじ",
  intro: "上から順に進めます。",
  steps: [
    {
      id: "s1",
      title: "画面を出す",
      goal: "index.html に見出しを出す",
      hints: ["`<h1>` を使う", "例:\n```js\nconst a = 1;\n```\nのように書く"],
      parts: [
        { name: "setupWorkspace", from: "lib/store.js", call: "await setupWorkspace(backend, 合言葉)", returns: "鍵" },
        { name: "backend.getWorkspace", from: "backend", call: "await backend.getWorkspace()", returns: "`null` かもの" },
      ],
      related: { assignments: ["js-01-loop", "no-such"], lessons: ["day0-what-is-programming"] },
      done_check: ["プレビューに見出しが出る"],
    },
  ],
};

const fakeActions: ProjectActions = {
  saveProjectDraft: vi.fn(),
  saveProjectVersion: vi.fn(),
  restoreProjectVersion: vi.fn(),
  publishProject: vi.fn(),
  unpublishProject: vi.fn(),
  refreshProjectLib: vi.fn(),
  loadHintConversation: vi.fn(),
  hintRemaining: vi.fn(),
};

function renderEditor(props: Partial<Parameters<typeof ProjectEditor>[0]> = {}) {
  return renderToStaticMarkup(
    <ProjectEditor
      userId="u1"
      initialFiles={{ "index.html": "<h1>hi</h1>", "lib/store.js": "" }}
      initialUpdatedAt={T0}
      versions={[]}
      publishedVersionId={null}
      publishedUrl={null}
      guide={null}
      relatedTitles={{ assignments: {}, lessons: {} }}
      actions={fakeActions}
      {...props}
    />,
  );
}

describe("道すじ", () => {
  it("ひな形は lib/store.js があるかで決める", () => {
    expect(guideTemplateOf({ "index.html": "", "lib/store.js": "" })).toBe("shift");
    expect(guideTemplateOf({ "index.html": "" })).toBe("empty");
  });

  it("related の題名を、課題・解説ごとに引く（見つからない id は入れない）", () => {
    const titles = relatedTitlesFor(guide, {
      assignment: (id) => (id === "js-01-loop" ? { title: "1から10" } : null),
      lesson: (id) => (id === "day0-what-is-programming" ? { title: "プログラミングとは" } : null),
    });
    expect(titles).toEqual({
      assignments: { "js-01-loop": "1から10" },
      lessons: { "day0-what-is-programming": "プログラミングとは" },
    });
    expect(relatedTitlesFor(null, { assignment: () => null, lesson: () => null })).toEqual({
      assignments: {},
      lessons: {},
    });
  });

  it("道すじの中身（ヒントのコード・部品・関係する課題と解説・できたと分かること）を出す", () => {
    const html = renderToStaticMarkup(
      <GuidePanel guide={guide} relatedTitles={{ assignments: { "js-01-loop": "1から10" }, lessons: {} }} />,
    );
    expect(html).toContain("上から順に進めます。");
    expect(html).toContain("画面を出す");
    expect(html).toContain('<code class="code-inline">&lt;h1&gt;</code>');
    expect(html).toContain("<pre");
    expect(html).toContain("const a = 1;");
    expect(html).toContain("setupWorkspace");
    expect(html).toContain("lib/store.js");
    expect(html).toContain("保存先（backend）のメソッド");
    expect(html).toMatch(/href="\/assignments\/js-01-loop"[^>]*>課題: 1から10/);
    // 題名が分からない id は id のまま
    expect(html).toMatch(/href="\/assignments\/no-such"[^>]*>課題: no-such/);
    expect(html).toMatch(/href="\/lessons\/day0-what-is-programming"[^>]*>解説: day0-what-is-programming/);
    expect(html).toContain("できたと分かること");
    expect(html).toContain("プレビューに見出しが出る");
  });

  it("YAML の折りたたみで入った、日本語のあいだの空白だけを取る", () => {
    expect(joinJapaneseLines("並べます。 まだ動かなくて")).toBe("並べます。まだ動かなくて");
    expect(joinJapaneseLines("`app.js` は type を見ます。 OK")).toBe("`app.js` は type を見ます。 OK");
  });

  it("部品の出どころを分かることばにする", () => {
    expect(partSource("backend")).toBe("保存先（backend）のメソッド");
    expect(partSource("supabase-js")).toContain("Supabase");
    expect(partSource("lib/store.js")).toBe("lib/store.js");
  });

  it("本物の shift の道すじを出せる", () => {
    const real = loadProjectGuide("shift") as ProjectGuide;
    const html = renderToStaticMarkup(<GuidePanel guide={real} relatedTitles={{ assignments: {}, lessons: {} }} />);
    for (const step of real.steps) expect(html).toContain(step.title);
  });

  it("guide が null なら道すじも「道すじ」の切りかえも出さない", () => {
    const without = renderEditor();
    expect(without).not.toContain("作り方の道すじ");
    expect(without).not.toContain(">道すじ<");
    const withGuide = renderEditor({ guide });
    expect(withGuide).toContain("作り方の道すじ");
    expect(withGuide).toContain(">道すじ<");
  });
});

describe("ProjectEditor", () => {
  it("保存（版にする）が主なボタンで、自動保存の説明・ファイル一覧・プレビュー・版の一覧を出す", () => {
    const html = renderEditor();
    expect(html).toMatch(/class="btn btn-primary[^"]*"[^>]*>保存（版にする）</);
    expect(html).not.toMatch(/class="btn btn-primary[^"]*"[^>]*>公開する</);
    expect(html).toContain("自動保存: オン");
    expect(html).toContain("lib/store.js");
    expect(html).toContain("プレビュー");
    expect(html).toContain("まだ版はありません");
    expect(html).toContain("まだ公開していません");
  });

  it("スマホの切りかえに「相談」があり、相談の欄（ヒントだけの説明と送るボタン）を出す", () => {
    const html = renderEditor();
    expect(html).toContain(">相談<");
    expect(html).toContain("AI はヒントだけを出します。コードは自分で書きます");
    expect(html).toContain(">送る<");
    // 最初は回数が分からないので出さない
    expect(html).not.toContain("今日あと");
    const onHint = renderEditor({ initialMobileTab: "hint" });
    expect(onHint).toMatch(/aria-pressed="true"[^>]*>相談</);
    // 最初は届いた印は無い
    expect(html).not.toContain(HINT_UNREAD_LABEL);
  });

  it("「相談」を開いていないあいだに返事が届いたら、切りかえに点と「返事が届きました」を付ける", () => {
    const unread = renderToStaticMarkup(<MobileTabButton label="相談" pressed={false} unread onClick={() => {}} />);
    expect(unread).toContain(">相談<");
    expect(unread).toMatch(/<span aria-hidden="true" class="[^"]*rounded-full[^"]*"><\/span>/);
    expect(unread).toContain(`<span class="sr-only">（${HINT_UNREAD_LABEL}）</span>`);
    expect(HINT_UNREAD_LABEL).toBe("返事が届きました");
    const read = renderToStaticMarkup(<MobileTabButton label="相談" pressed={false} onClick={() => {}} />);
    expect(read).not.toContain(HINT_UNREAD_LABEL);
    expect(read).not.toContain("rounded-full");
  });

  it("消す・戻す・公開をやめるの確かめの文は、何が起きるかを書く", () => {
    expect(removeConfirmText("a.js")).toContain("「a.js」を消します");
    expect(restoreConfirmText("2026-12-09T03:04:00.000Z")).toContain("12月9日 12:04の版に戻します");
    expect(UNPUBLISH_CONFIRM_TEXT).toContain("見られなくなります");
  });
});

describe("画面の部品", () => {
  it("見つからないファイルがあれば、プレビューの上に名前を出す", () => {
    expect(renderToStaticMarkup(<MissingFiles missing={[]} />)).toBe("");
    const html = renderToStaticMarkup(<MissingFiles missing={["style.css", "lib/crypto.js"]} />);
    expect(html).toContain("見つからないファイル: style.css, lib/crypto.js");
  });

  it("公開中は URL・コピー・公開をやめる、公開していなければ公開ボタンだけ", () => {
    const props = { busy: null, conflict: false, message: null, onPublish: () => {}, onUnpublish: () => {} };
    const on = renderToStaticMarkup(<PublishPanelView {...props} url="https://pub.example/p/abc/" />);
    expect(on).toContain('href="https://pub.example/p/abc/"');
    expect(on).toContain("コピー");
    expect(on).toContain("公開をやめる");
    const off = renderToStaticMarkup(<PublishPanelView {...props} url={null} />);
    expect(off).toContain("公開");
    expect(off).not.toContain("公開をやめる");
    const done = renderToStaticMarkup(
      <PublishPanelView {...props} url="https://pub.example/p/abc/" message={{ text: "公開しました", tone: "info" }} />,
    );
    expect(done).toContain("公開しました");
  });

  it("公開中は、次にやること（振り返り・ポートフォリオ）へのリンクを出す。公開していなければ出さない", () => {
    const props = { busy: null, conflict: false, message: null, onPublish: () => {}, onUnpublish: () => {} };
    const on = renderToStaticMarkup(<PublishPanelView {...props} url="https://pub.example/p/abc/" />);
    expect(on).toContain('href="/development/retro"');
    expect(on).toContain("振り返りを書く");
    expect(on).toContain('href="/portfolio"');
    const off = renderToStaticMarkup(<PublishPanelView {...props} url={null} />);
    expect(off).not.toContain('href="/development/retro"');
  });

  it("URL のコピーに失敗したら failed（画面はその文言を出す）", async () => {
    expect(await copyUrl("https://pub.example/p/abc/", { writeText: async () => {} })).toBe("copied");
    expect(
      await copyUrl("https://pub.example/p/abc/", {
        writeText: async () => {
          throw new Error("denied");
        },
      }),
    ).toBe("failed");
    expect(await copyUrl("https://pub.example/p/abc/", undefined)).toBe("failed");
    expect(COPY_FAILED_TEXT).toContain("コピーできませんでした");
  });

  it("版の一覧に日時・ひとこと・開く・戻すを出し、公開中の版に印をつける", () => {
    const html = renderToStaticMarkup(
      <VersionListView
        versions={[
          { id: "v2", note: "公開", created_at: "2026-12-09T03:04:00.000Z" },
          { id: "v1", note: "", created_at: "2026-12-08T03:04:00.000Z" },
        ]}
        publishedVersionId="v2"
        disabled={false}
        onRestore={() => {}}
      />,
    );
    expect(html).toContain('href="/development/project?version=v2"');
    expect(html).toContain("戻す");
    expect(html).toContain("公開中");
    expect(html).toContain("（ひとことなし）");
    expect(html).toContain("12月9日");
  });
});

describe("部品を新しくする", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("libOutdated が無ければボタンを出さず、あれば保存の欄に説明と一緒に出す", () => {
    expect(renderEditor()).not.toContain("部品を新しくする");
    expect(renderEditor({ libOutdated: false })).not.toContain("部品を新しくする");
    const html = renderEditor({ libOutdated: true });
    expect(html).toMatch(/<button type="button"[^>]*>部品を新しくする</);
    expect(html).toContain(LIB_REFRESH_HELP);
    expect(LIB_REFRESH_HELP).toBe(
      "lib/ の中だけを、新しい部品に入れかえます。app.js・index.html・style.css・config.js は変わりません",
    );
    // 保存の欄の中（公開の欄より前）
    expect(html.indexOf("部品を新しくする")).toBeGreaterThan(html.indexOf("保存（版にする）"));
    expect(html.indexOf("部品を新しくする")).toBeLessThan(html.indexOf("まだ公開していません"));
  });

  it("ボタンは、ほかの処理中・衝突のあいだは押せない", () => {
    const idle = renderToStaticMarkup(<LibRefreshView busy={null} conflict={false} onRefresh={() => {}} />);
    expect(idle).not.toContain("disabled");
    const busy = renderToStaticMarkup(<LibRefreshView busy="lib" conflict={false} onRefresh={() => {}} />);
    expect(busy).toContain("disabled");
    expect(busy).toContain("入れかえています…");
    const conflict = renderToStaticMarkup(<LibRefreshView busy={null} conflict onRefresh={() => {}} />);
    expect(conflict).toContain("disabled");
  });

  it("押すと、未保存の編集をふくむ今の中身で refreshProjectLib を1回呼び、ボタンを隠してメッセージを出す", async () => {
    const { sync, calls } = setup();
    sync.change(f("まだ保存していない"));
    const newFiles = { ...f("まだ保存していない"), "lib/rules.js": "new" };
    const refresh = vi.fn(async () => ({ ok: true as const, files: newFiles, versionId: "v1", updatedAt: T1 }));
    const r = await runLibRefresh(sync, refresh, () => f("まだ保存していない"));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith(f("まだ保存していない"), T0);
    expect(r).toEqual({ done: true, files: newFiles, message: { text: LIB_REFRESHED_TEXT, tone: "info" } });
    expect(LIB_REFRESHED_TEXT).toBe("部品を新しくしました（版にも残しました）");
    expect(sync.base()).toBe(T1);
    expect(sync.latest()).toEqual(newFiles);
    expect(sync.hasUnsaved()).toBe(false);
    // 書きかけの自動保存は、もう送らない（同じ中身を書いた）
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toHaveLength(0);
  });

  it("もう新しかった（書いていない）ときは、ボタンを隠し、未保存の編集はあとで自動保存する", async () => {
    const { sync, calls } = setup();
    sync.change(f("まだ保存していない"));
    const refresh = vi.fn(async (files: ProjectFiles, b: string) => ({
      ok: true as const,
      files,
      versionId: null,
      updatedAt: b,
    }));
    const r = await runLibRefresh(sync, refresh, () => f("まだ保存していない"));
    expect(r.done).toBe(true);
    expect(r.files).toBeNull();
    expect(r.message?.tone).toBe("info");
    expect(sync.hasUnsaved()).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
    expect(calls[0].files).toEqual(f("まだ保存していない"));
  });

  it("断られたら、ボタンを残してエラーを出す", async () => {
    const { sync } = setup();
    const refresh = vi.fn(async () => ({ ok: false as const, message: "今日の保存は200回までです" }));
    const r = await runLibRefresh(sync, refresh, () => f("start"));
    expect(r).toEqual({ done: false, files: null, message: { text: "今日の保存は200回までです", tone: "error" } });
  });
});
