import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/development/actions", () => ({ saveArtifact: vi.fn(), reviewArtifact: vi.fn() }));

import { reviewArtifact, saveArtifact } from "@/app/development/actions";
import {
  FREE_VIEW,
  formBody,
  openEditorView,
  PhaseEditor,
  PhaseEditorView,
  editorHandlers,
  editorReducer,
  type EditorAction,
  editorViewState,
  initialEditorBody,
  initialEditorState,
  type EditorState,
  reviewIfReady,
  saveAndClearDraft,
  scheduleListSlow,
  startListSlowTimer,
  LIST_SLOW_MS,
  type PhaseEditorViewProps,
} from "@/app/development/[phase]/phase-editor";
import { loadAllPhases } from "@/lib/content/phase";
import { DAILY_REVIEW_LIMIT, REVIEW_BODY_MAX } from "@/lib/development";
import { bodyToFields, emptyValues, fieldsToBody, parseTemplate, type TemplateShape } from "@/lib/phases/structured";
import { setValue } from "@/lib/phases/structured-values";
import { clearDraft, draftKey, readDraft, writeDraft } from "@/lib/phase-draft";

const criteria = [
  { id: "problem", title: "誰の何の困りごとかが一文で書かれている" },
  { id: "scope", title: "作る範囲が絞れている" },
];

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  };
}

function renderEditor(props: Partial<Parameters<typeof PhaseEditor>[0]> = {}) {
  return renderToStaticMarkup(
    <PhaseEditor
      phase="plan"
      userId="u1"
      template={"# ひな形\n困りごと:"}
      savedBody={null}
      locked={false}
      reviewMax={REVIEW_BODY_MAX}
      criteria={criteria}
      next={{ href: "/development/requirements", label: "次は要件定義へ" }}
      listedLatestId={null}
      reviewDailyLimit={DAILY_REVIEW_LIMIT}
      {...props}
    />,
  );
}

function renderView(props: Partial<PhaseEditorViewProps> = {}) {
  return renderToStaticMarkup(
    <PhaseEditorView
      body="本文"
      dirty={false}
      locked={false}
      restored={false}
      busy={null}
      message={null}
      review={null}
      criteria={criteria}
      next={{ href: "/development/requirements", label: "次は要件定義へ" }}
      view={FREE_VIEW}
      shape={null}
      reviewDailyLimit={DAILY_REVIEW_LIMIT}
      onChange={() => {}}
      onFormChange={() => {}}
      onUseForm={() => {}}
      onUseFree={() => {}}
      onSave={() => {}}
      onReview={() => {}}
      {...props}
    />,
  );
}

function viewProps(s: EditorState, shape: TemplateShape | null = null, template = "# ひな形"): PhaseEditorViewProps {
  return {
    ...editorViewState(s, template),
    locked: false,
    criteria,
    next: { href: "/development/requirements", label: "次は要件定義へ" },
    shape,
    reviewDailyLimit: DAILY_REVIEW_LIMIT,
    onChange: () => {},
    onFormChange: () => {},
    onUseForm: () => {},
    onUseFree: () => {},
    onSave: () => {},
    onReview: () => {},
  };
}

/** ボタンの開始タグ（名前で探す） */
function buttonTag(html: string, name: string): string | null {
  const m = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].find((b) => b[1].includes(name));
  return m ? m[0].slice(0, m[0].indexOf(">") + 1) : null;
}

beforeEach(() => {
  vi.mocked(saveArtifact).mockReset();
  vi.mocked(reviewArtifact).mockReset();
  vi.stubGlobal("localStorage", memoryStorage());
});
afterEach(() => vi.unstubAllGlobals());

describe("PhaseEditor", () => {
  it("保存版が無ければひな形が入っている", () => {
    const html = renderEditor();
    expect(html).toMatch(/<textarea[^>]*>\s*# ひな形\n困りごと:<\/textarea>/);

    const saved = renderEditor({ savedBody: "保存した企画" });
    expect(saved).toMatch(/<textarea[^>]*>\s*保存した企画<\/textarea>/);
    expect(saved).not.toContain("# ひな形");
  });

  it("保存版と違う下書きがあれば下書きを出して知らせる", () => {
    expect(initialEditorBody("保存版", "下書き")).toEqual({ body: "下書き", restored: true });
    expect(initialEditorBody("保存版", "保存版")).toEqual({ body: "保存版", restored: false });
    expect(initialEditorBody("保存版", null)).toEqual({ body: "保存版", restored: false });

    const html = renderView({ body: "下書き", restored: true, dirty: true });
    expect(html).toContain("保存していない下書きがあります");
    expect(html).toMatch(/<textarea[^>]*>\s*下書き<\/textarea>/);
    expect(renderView()).not.toContain("保存していない下書きがあります");
  });

  it("保存すると下書きを消す", async () => {
    const key = draftKey("u1", "plan");
    writeDraft(key, "新しい本文");
    vi.mocked(saveArtifact).mockResolvedValue({ ok: true, id: "a1" });
    await expect(saveAndClearDraft("plan", "新しい本文", key, () => "新しい本文")).resolves.toEqual({ ok: true, id: "a1" });
    expect(saveArtifact).toHaveBeenCalledWith("plan", "新しい本文");
    expect(readDraft(key)).toBeNull();

    // 保存できなかったときは下書きを残す
    writeDraft(key, "まだの本文");
    vi.mocked(saveArtifact).mockResolvedValue({ ok: false, message: "保存できませんでした" });
    await saveAndClearDraft("plan", "まだの本文", key, () => "まだの本文");
    expect(readDraft(key)).toBe("まだの本文");
  });

  it("保存中に書き足した下書きは、保存のあとも新しい本文で残る", async () => {
    const key = draftKey("u1", "plan");
    let current = "送った本文";
    writeDraft(key, current);
    vi.mocked(saveArtifact).mockImplementation(async () => {
      // 保存の返事を待つ間に書き足し、500ms の下書きが書かれた
      current = "送った本文と、書き足した文";
      writeDraft(key, current);
      return { ok: true, id: "a1" };
    });
    await saveAndClearDraft("plan", "送った本文", key, () => current);
    expect(readDraft(key)).toBe("送った本文と、書き足した文");

    // 書き足した分がまだ下書きに書かれていなくても（500ms 前）、今の本文を残す
    vi.mocked(saveArtifact).mockImplementation(async () => {
      current = "さらに書き足した";
      return { ok: true, id: "a2" };
    });
    clearDraft(key);
    await saveAndClearDraft("plan", "送った本文と、書き足した文", key, () => current);
    expect(readDraft(key)).toBe("さらに書き足した");
  });

  it("マウント時の下書きの復元を状態に反映する", () => {
    const start = initialEditorState("保存版", "保存版");
    const restored = editorReducer(start, { type: "restore", draft: "下書き" });
    expect(restored.body).toBe("下書き");
    expect(restored.restored).toBe(true);
    const view = renderToStaticMarkup(
      <PhaseEditorView {...viewProps(restored)} />,
    );
    expect(view).toContain("保存していない下書きがあります");
    expect(view).toContain("保存していない変更があります");

    expect(editorReducer(start, { type: "restore", draft: "保存版" })).toBe(start);
    expect(editorReducer(start, { type: "restore", draft: null })).toBe(start);
    // 保存版が無ければ、ひな形と比べる
    const fresh = initialEditorState("# ひな形", null);
    expect(editorReducer(fresh, { type: "restore", draft: "# ひな形" })).toBe(fresh);
    expect(editorReducer(fresh, { type: "restore", draft: "書いた" }).body).toBe("書いた");
  });

  it("レビューの開始から終了まで、busy とボタンが移り変わる", () => {
    let s = initialEditorState("本文", "本文");
    s = editorReducer(s, { type: "reviewStart" });
    expect(s.busy).toBe("review");
    let html = renderToStaticMarkup(<PhaseEditorView {...viewProps(s)} />);
    expect(buttonTag(html, "保存")).toContain("disabled");
    expect(buttonTag(html, "AI にレビューしてもらう")).toContain("disabled");
    expect(html).toContain("レビュー中…（30秒ほどかかることがあります）");

    // レビュー中に保存を押しても変わらない（もう一度のレビューは editorHandlers が busy の ref で止める）
    expect(editorReducer(s, { type: "saveStart" })).toBe(s);

    s = editorReducer(s, { type: "reviewDone", outcome: { review: { status: "unavailable", message: "いまは無理" } } });
    expect(s.busy).toBeNull();
    html = renderToStaticMarkup(<PhaseEditorView {...viewProps(s)} />);
    expect(buttonTag(html, "保存")).not.toContain("disabled");
    expect(buttonTag(html, "AI にレビューしてもらう")).not.toContain("disabled");
    expect(html).not.toContain("レビュー中…");
    expect(html).toContain("いまは無理");

    // 断られたとき（未保存）は busy にならず、文言だけ出す
    const dirty = editorReducer(initialEditorState("本文", "本文"), { type: "change", body: "書き足した" });
    const blocked = editorReducer(dirty, { type: "reviewBlocked", message: "先に保存してください" });
    expect(blocked.busy).toBeNull();
    expect(blocked.message).toEqual({ text: "先に保存してください", tone: "error" });
  });

  it("保存の開始から終了まで、busy と保存版が移り変わる", () => {
    let s = editorReducer(initialEditorState("# ひな形", null), { type: "change", body: "企画A" });
    s = editorReducer(s, { type: "saveStart" });
    expect(s.busy).toBe("save");
    expect(buttonTag(renderToStaticMarkup(<PhaseEditorView {...viewProps(s)} />), "保存")).toContain("disabled");
    // 保存中に書き足す
    s = editorReducer(s, { type: "change", body: "企画AB" });
    s = editorReducer(s, { type: "saveDone", sent: "企画A", result: { ok: true, id: "a1" } });
    expect(s.busy).toBeNull();
    expect(s.saved).toBe("企画A");
    expect(s.body).toBe("企画AB");
    expect(editorViewState(s, "# ひな形").dirty).toBe(true);

    const failed = editorReducer(editorReducer(s, { type: "saveStart" }), {
      type: "saveDone",
      sent: "企画AB",
      result: { ok: false, message: "保存できませんでした" },
    });
    expect(failed.busy).toBeNull();
    expect(failed.saved).toBe("企画A");
    expect(failed.message).toEqual({ text: "保存できませんでした", tone: "error" });
  });

  it("未保存の変更があればレビューを呼ばない", async () => {
    const r = await reviewIfReady({ phase: "plan", body: "書き足した", savedBody: "保存版", max: REVIEW_BODY_MAX });
    expect(r).toEqual({ message: "先に保存してください" });
    const never = await reviewIfReady({ phase: "plan", body: "ひな形", savedBody: null, max: REVIEW_BODY_MAX });
    expect(never).toEqual({ message: "先に保存してください" });
    expect(reviewArtifact).not.toHaveBeenCalled();
  });

  it("8,001字ならレビューを呼ばず上限を出す", async () => {
    const body = "あ".repeat(8001);
    const r = await reviewIfReady({ phase: "plan", body, savedBody: body, max: REVIEW_BODY_MAX });
    expect("message" in r && r.message).toContain("8,001字");
    expect("message" in r && r.message).toContain("8,000字");
    expect(reviewArtifact).not.toHaveBeenCalled();

    // ちょうど 8,000字なら呼ぶ
    const ok = "あ".repeat(8000);
    vi.mocked(reviewArtifact).mockResolvedValue({
      ok: true,
      review: { status: "ok", result: { criteria: [], summary: "よいです" } },
    });
    await reviewIfReady({ phase: "plan", body: ok, savedBody: ok, max: REVIEW_BODY_MAX });
    expect(reviewArtifact).toHaveBeenCalledWith("plan");
  });

  it("レビュー中は保存とレビューのボタンが押せない", () => {
    const html = renderView({ busy: "review" });
    expect(buttonTag(html, "保存")).toContain("disabled");
    expect(buttonTag(html, "AI にレビューしてもらう")).toContain("disabled");
    expect(html).toContain("レビュー中…（30秒ほどかかることがあります）");

    const idle = renderView();
    expect(buttonTag(idle, "保存")).not.toContain("disabled");
    expect(buttonTag(idle, "AI にレビューしてもらう")).not.toContain("disabled");
    expect(idle).not.toContain("レビュー中…");
  });

  it("レビュー中はボタンに進みの帯（data-progress）と、結果の場所に骨組みを出し、終われば消す", () => {
    const busy = renderView({ busy: "review" });
    expect(buttonTag(busy, "AI にレビューしてもらう")).toContain("data-progress");
    expect(busy).toContain('data-testid="review-skeleton"');
    // 骨組みは読み上げない
    expect(busy).toMatch(/<div aria-hidden="true" data-testid="review-skeleton"/);

    const idle = renderView();
    expect(buttonTag(idle, "AI にレビューしてもらう")).not.toContain("data-progress");
    expect(idle).not.toContain("review-skeleton");
    // 保存中はレビューの帯も骨組みも出さない
    const saving = renderView({ busy: "save" });
    expect(buttonTag(saving, "AI にレビューしてもらう")).not.toContain("data-progress");
    expect(saving).not.toContain("review-skeleton");
  });

  it("unavailable の文言を出す", async () => {
    const message = "いまは AI のレビューを受けられませんでした。先に進めます。あとでもう一度レビューできます";
    vi.mocked(reviewArtifact).mockResolvedValue({ ok: true, review: { status: "unavailable", message } });
    const r = await reviewIfReady({ phase: "plan", body: "本文", savedBody: "本文", max: REVIEW_BODY_MAX });
    expect(r).toEqual({ review: { status: "unavailable", message } });
    expect(renderView({ review: { status: "unavailable", message } })).toContain(message);

    // サーバーが断ったとき（ok: false）は、その文言をそのまま出す
    vi.mocked(reviewArtifact).mockResolvedValue({ ok: false, message: "今日のレビューは20回までです。明日またどうぞ" });
    await expect(
      reviewIfReady({ phase: "plan", body: "本文", savedBody: "本文", max: REVIEW_BODY_MAX }),
    ).resolves.toEqual({ message: "今日のレビューは20回までです。明日またどうぞ" });
  });

  it("レビューの結果を基準ごとに出し、そのあと全体のひとことを出す", () => {
    const html = renderView({
      review: {
        status: "ok",
        result: {
          criteria: [
            { id: "problem", verdict: "ok", reason: "誰が困っているか分かります。" },
            { id: "scope", verdict: "improve", reason: "範囲が広いです。", question: "最初に要る機能はどれですか？" },
          ],
          summary: "全体としてよく書けています。",
        },
      },
    });
    const order = [
      "誰の何の困りごとかが一文で書かれている",
      "できている",
      "誰が困っているか分かります。",
      "作る範囲が絞れている",
      "直すとよい",
      "範囲が広いです。",
      "最初に要る機能はどれですか？",
      "全体としてよく書けています。",
    ].map((s) => html.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("閉じているフェーズでは書けない・ボタンが無い", () => {
    const html = renderEditor({ locked: true, savedBody: null });
    expect(html).toMatch(/<textarea[^>]*readOnly=""/i);
    expect(buttonTag(html, "保存")).toBeNull();
    expect(buttonTag(html, "AI にレビューしてもらう")).toBeNull();

    const open = renderEditor();
    expect(open).not.toMatch(/<textarea[^>]*readOnly/i);
  });

  describe("editorHandlers（ボタンの処理）", () => {
    /** 本物の reducer で状態を進める。ref は描画のあとの effect を待たない（handlers が書いた値だけ） */
    function harness(initialBody: string, saved: string | null) {
      let state = initialEditorState(initialBody, saved);
      const actions: EditorAction[] = [];
      const refs = {
        body: { current: initialBody },
        saved: { current: saved },
        busy: { current: null as "save" | "review" | null },
        reviewQueued: { current: false },
      };
      const dispatch = (a: EditorAction) => {
        actions.push(a);
        state = editorReducer(state, a);
      };
      const h = editorHandlers({
        phase: "plan",
        draftKeyName: draftKey("u1", "plan"),
        reviewMax: REVIEW_BODY_MAX,
        refs,
        dispatch,
        flushDraft: () => {},
      });
      return { h, refs, dispatch, actions, get state() { return state; } };
    }

    it("保存できた直後（effect の前）にレビューを押しても、レビューを頼んで busy が残らない", async () => {
      vi.mocked(saveArtifact).mockResolvedValue({ ok: true, id: "a1" });
      vi.mocked(reviewArtifact).mockResolvedValue({ ok: true, review: { status: "unavailable", message: "いまは無理" } });
      const t = harness("# ひな形", null);
      t.refs.body.current = "企画A";
      t.dispatch({ type: "change", body: "企画A" });

      await t.h.onSave();
      expect(t.state.saved).toBe("企画A");
      // 描画・effect を待たずにすぐ押す
      const reviewing = t.h.onReview();
      expect(t.state.busy).toBe("review");
      await reviewing;
      expect(reviewArtifact).toHaveBeenCalledTimes(1);
      expect(t.state.busy).toBeNull();
      expect(t.state.review).toEqual({ status: "unavailable", message: "いまは無理" });
    });

    it("断るときは reviewBlocked だけを送り、busy にならずサーバーも呼ばない", async () => {
      const t = harness("保存版", "保存版");
      t.refs.body.current = "書き足した";
      t.dispatch({ type: "change", body: "書き足した" });
      await t.h.onReview();
      expect(reviewArtifact).not.toHaveBeenCalled();
      expect(t.actions.at(-1)).toEqual({ type: "reviewBlocked", message: "先に保存してください" });
      expect(t.state.busy).toBeNull();
      expect(t.state.message).toEqual({ text: "先に保存してください", tone: "error" });
    });

    it("保存に失敗したら保存版は変わらず、レビューは断る", async () => {
      vi.mocked(saveArtifact).mockResolvedValue({ ok: false, message: "保存できませんでした" });
      const t = harness("# ひな形", null);
      t.refs.body.current = "企画A";
      t.dispatch({ type: "change", body: "企画A" });
      await t.h.onSave();
      expect(t.refs.saved.current).toBeNull();
      await t.h.onReview();
      expect(reviewArtifact).not.toHaveBeenCalled();
      expect(t.state.busy).toBeNull();
    });

    it("レビュー中にもう一度押しても二重に頼まない", async () => {
      let resolve!: (v: Awaited<ReturnType<typeof reviewArtifact>>) => void;
      vi.mocked(reviewArtifact).mockImplementation(() => new Promise((r) => (resolve = r)));
      const t = harness("保存版", "保存版");
      const first = t.h.onReview();
      await t.h.onReview();
      await t.h.onSave();
      expect(t.actions.filter((a) => a.type === "reviewStart")).toHaveLength(1);
      expect(saveArtifact).not.toHaveBeenCalled();
      resolve({ ok: true, review: { status: "unavailable", message: "x" } });
      await first;
      expect(reviewArtifact).toHaveBeenCalledTimes(1);
      expect(t.state.busy).toBeNull();
    });

    /** 保存の返事を待たせる。resolve で返す */
    function pendingSave() {
      let resolve!: (v: Awaited<ReturnType<typeof saveArtifact>>) => void;
      vi.mocked(saveArtifact).mockImplementation(() => new Promise((r) => (resolve = r)));
      return (v: Awaited<ReturnType<typeof saveArtifact>>) => resolve(v);
    }

    it("保存中にレビューを押すと、保存が終わってからレビューを1回だけ頼む", async () => {
      const answer = pendingSave();
      vi.mocked(reviewArtifact).mockResolvedValue({ ok: true, review: { status: "unavailable", message: "いまは無理" } });
      const t = harness("# ひな形", null);
      t.refs.body.current = "企画A";
      t.dispatch({ type: "change", body: "企画A" });
      t.actions.length = 0;

      const saving = t.h.onSave();
      await t.h.onReview();
      await t.h.onReview();
      expect(reviewArtifact).not.toHaveBeenCalled();
      expect(t.state.reviewQueued).toBe(true);
      expect(t.actions.filter((a) => a.type === "reviewQueued")).toHaveLength(1);

      answer({ ok: true, id: "a1" });
      await saving;
      expect(reviewArtifact).toHaveBeenCalledTimes(1);
      expect(t.actions.map((a) => a.type)).toEqual(["saveStart", "reviewQueued", "saveDone", "reviewStart", "reviewDone"]);
      expect(t.state.reviewQueued).toBe(false);
      expect(t.state.busy).toBeNull();
      expect(t.refs.reviewQueued.current).toBe(false);
    });

    it("保存に失敗したら、待っていたレビューは頼まない", async () => {
      const answer = pendingSave();
      const t = harness("# ひな形", null);
      t.refs.body.current = "企画A";
      t.dispatch({ type: "change", body: "企画A" });
      const saving = t.h.onSave();
      await t.h.onReview();
      expect(t.state.reviewQueued).toBe(true);
      answer({ ok: false, message: "保存できませんでした" });
      await saving;
      expect(reviewArtifact).not.toHaveBeenCalled();
      expect(t.state.reviewQueued).toBe(false);
      expect(t.refs.reviewQueued.current).toBe(false);
      expect(t.state.message).toEqual({ text: "保存できませんでした", tone: "error" });
    });

    it("保存中に書き足したら、待っていたレビューは「保存しました。そのあと書き足した分を、先に保存してください」で断る", async () => {
      const answer = pendingSave();
      const t = harness("# ひな形", null);
      t.refs.body.current = "企画A";
      t.dispatch({ type: "change", body: "企画A" });
      const saving = t.h.onSave();
      await t.h.onReview();
      t.refs.body.current = "企画AB";
      t.dispatch({ type: "change", body: "企画AB" });
      answer({ ok: true, id: "a1" });
      await saving;
      expect(reviewArtifact).not.toHaveBeenCalled();
      // 「保存しました」が消えて失敗に見えないよう、保存できたことも書く
      expect(t.actions.at(-1)).toEqual({
        type: "reviewBlocked",
        message: "保存しました。そのあと書き足した分を、先に保存してください",
      });
      expect(t.state.reviewQueued).toBe(false);
      expect(t.state.busy).toBeNull();
    });

    it("レビュー中にレビューを押しても、待ちにはしない", async () => {
      let resolve!: (v: Awaited<ReturnType<typeof reviewArtifact>>) => void;
      vi.mocked(reviewArtifact).mockImplementation(() => new Promise((r) => (resolve = r)));
      const t = harness("保存版", "保存版");
      const first = t.h.onReview();
      await t.h.onReview();
      expect(t.actions.some((a) => a.type === "reviewQueued")).toBe(false);
      expect(t.refs.reviewQueued.current).toBe(false);
      resolve({ ok: true, review: { status: "unavailable", message: "x" } });
      await first;
      expect(reviewArtifact).toHaveBeenCalledTimes(1);
    });
  });
});

describe("保存中のレビュー（F1）", () => {
  it("保存中はレビューのボタンを押せ、保存のボタンは押せない", () => {
    const html = renderView({ busy: "save" });
    expect(buttonTag(html, "保存")).toContain("disabled");
    expect(buttonTag(html, "AI にレビューしてもらう")).not.toContain("disabled");
  });

  it("保存のあとのレビューを待っているあいだは、そのことを知らせる", () => {
    let s = editorReducer(initialEditorState("# ひな形", null), { type: "change", body: "企画A" });
    s = editorReducer(s, { type: "saveStart" });
    s = editorReducer(s, { type: "reviewQueued" });
    expect(s.reviewQueued).toBe(true);
    const html = renderToStaticMarkup(<PhaseEditorView {...viewProps(s)} />);
    expect(html).toMatch(/<p role="status"[^>]*>保存が終わったら、続けて AI のレビューを頼みます<\/p>/);
    expect(renderView()).not.toContain("保存が終わったら、続けて");

    // 保存が終わったら（できても・できなくても）下ろす
    expect(editorReducer(s, { type: "saveDone", sent: "企画A", result: { ok: true, id: "a1" } }).reviewQueued).toBe(false);
    expect(editorReducer(s, { type: "saveDone", sent: "企画A", result: { ok: false, message: "x" } }).reviewQueued).toBe(false);
    expect(editorReducer(s, { type: "saveError" }).reviewQueued).toBe(false);
    expect(editorReducer(s, { type: "reviewStart" }).reviewQueued).toBe(false);
    expect(editorReducer(s, { type: "reviewBlocked", message: "先に保存してください" }).reviewQueued).toBe(false);
  });
});

describe("PhaseEditorView の書く欄の説明とお知らせ", () => {
  it("ラベルは「本文」で、記号の意味を書く欄に結びつけて出す", () => {
    const html = renderView();
    expect(html).not.toContain("Markdown");
    expect(html).toMatch(/<label[^>]*for="phase-body"[^>]*>\s*本文\s*<\/label>/);
    expect(html).toMatch(/<p id="phase-body-hint"[^>]*>[^<]*# は見出し[^<]*<\/p>/);
    expect(html).toMatch(/<textarea[^>]*aria-describedby="phase-body-hint"/);
  });

  it("読み取りだけのときは記号の説明を出さない", () => {
    expect(renderView({ locked: true })).not.toContain("phase-body-hint");
  });

  it("レビューが届いたことを、いつも置いてあるお知らせの欄で伝える", () => {
    const live = /<p[^>]*aria-live="polite"[^>]*>([^<]*)<\/p>/;
    expect(renderView().match(live)?.[1]).toBe("");
    const ok = renderView({ review: { status: "ok", result: { criteria: [], summary: "よいです" } } });
    expect(ok.match(live)?.[1]).toBe("レビューが届きました");
    const down = renderView({ review: { status: "unavailable", message: "いまは無理" } });
    expect(down.match(live)?.[1]).toBe("レビューが届きました");
  });
});

describe("レビューのあとの、次へのリンク", () => {
  const nextLink = 'href="/development/requirements"';
  it("レビューを受けたら（ok）、レビューのすぐ下に次へのリンクを出す", () => {
    const html = renderView({ review: { status: "ok", result: { criteria: [], summary: "よいです" } } });
    expect(html).toContain(nextLink);
    expect(html).toContain("次は要件定義へ");
    expect(html).toContain("書き直して保存すると、もう一度レビューを受けられます");
    expect(html.indexOf("よいです")).toBeLessThan(html.indexOf(nextLink));
  });
  it("AI のレビューを受けられなかったとき（unavailable）も、先に進めるのでリンクを出す", () => {
    const html = renderView({ review: { status: "unavailable", message: "いまは無理" } });
    expect(html).toContain(nextLink);
  });
  it("レビューがまだのとき・断られたとき（message）は出さない", () => {
    expect(renderView()).not.toContain(nextLink);
    expect(renderView({ message: { text: "今日はもうレビューを受けられません", tone: "error" } })).not.toContain(nextLink);
  });
});

const planTemplate = loadAllPhases().find((p) => p.id === "plan")!.template;
const planShape = parseTemplate(planTemplate);
const retroTemplate = loadAllPhases().find((p) => p.id === "retro")!.template;
const retroShape = parseTemplate(retroTemplate);

describe("書き方の切りかえ", () => {
  it("openEditorView: ひな形そのものは項目ごとで開く", () => {
    const view = openEditorView(planShape, planTemplate, "open");
    expect(view.mode).toBe("form");
  });

  it("openEditorView: 分けられない本文はまとめてで開き、N1 の文に理由を入れる", () => {
    expect(openEditorView(planShape, "# 企画\n\n## メモ\n", "open")).toEqual({
      mode: "free",
      notice:
        "この文章は、ひな形と形がちがうところがあるので「まとめて書く」形で開きました（「## メモ」は、ひな形にない見出しです）。書いた文はそのままです",
    });
  });

  it("openEditorView: ひな形が読めなければ notice の無いまとめて", () => {
    expect(openEditorView(null, "なんでも", "open")).toEqual({ mode: "free", notice: null });
  });

  it("useFree は本文を変えない", () => {
    const start = initialEditorState(planTemplate, null, openEditorView(planShape, planTemplate, "open"));
    const next = editorReducer(start, { type: "useFree" });
    expect(next.body).toBe(planTemplate);
    expect(next.view).toEqual(FREE_VIEW);
  });

  it("useForm: 分けられないときは切りかえず N2 を出し、本文を変えない", () => {
    const body = "# 企画\n\n## メモ\nあ\n";
    const start = initialEditorState(body, body);
    const next = editorReducer(start, { type: "useForm", opened: bodyToFields(planShape, body) });
    expect(next.body).toBe(body);
    expect(next.view).toEqual({
      mode: "free",
      notice: "項目ごとに分けられません（「## メモ」は、ひな形にない見出しです）。このまま「まとめて書く」形で書けます",
    });
  });

  it("useForm: 分けられても本文は変えない", () => {
    const body = "## 使う場所\n自分だけ\n";
    const start = initialEditorState(body, body);
    const next = editorReducer(start, { type: "useForm", opened: bodyToFields(planShape, body) });
    expect(next.body).toBe(body);
    expect(next.view.mode).toBe("form");
  });

  it("formChange は本文と値を変え、メッセージを消す", () => {
    let s = initialEditorState(planTemplate, null, openEditorView(planShape, planTemplate, "open"));
    s = editorReducer(s, { type: "reviewBlocked", message: "先に保存してください" });
    const values = setValue(emptyValues(planShape), "s0.p0", "困りごと");
    const next = editorReducer(s, { type: "formChange", values, body: "新しい本文" });
    expect(next.body).toBe("新しい本文");
    expect(next.view).toEqual({ mode: "form", values });
    expect(next.message).toBeNull();
  });

  it("formBody: ひな形から何も書いていなければひな形の文字列そのもの", () => {
    const body = formBody(planShape, emptyValues(planShape), planTemplate);
    expect(body).toBe(planTemplate);
    const s = initialEditorState(planTemplate, null, openEditorView(planShape, planTemplate, "open"));
    expect(editorViewState(editorReducer(s, { type: "formChange", values: emptyValues(planShape), body }), planTemplate).dirty).toBe(false);
  });

  it("formBody: 書いて元に戻したら保存版の文字列そのもの", () => {
    const saved = "# 振り返り\n\n## 作ったもの／作らなかったもの\n\n作ったもの: A\n";
    const opened = bodyToFields(retroShape, saved);
    if (!opened.ok) throw new Error(opened.reason);
    // 組み立てると形は変わる（作ったもの: と - A の 2 行）が、本文は保存版のまま
    expect(fieldsToBody(retroShape, opened.values)).not.toBe(saved);
    const changed = setValue(opened.values, "s0.p0", "AB");
    const back = setValue(changed, "s0.p0", "A");
    expect(formBody(retroShape, back, saved)).toBe(saved);
  });

  it("formBody: 1 字でも変えたら組み立てた本文", () => {
    const values = setValue(emptyValues(planShape), "s3.p0", "自分だけ");
    expect(formBody(planShape, values, planTemplate)).toBe(fieldsToBody(planShape, values));
    expect(formBody(planShape, values, planTemplate)).toContain("## 使う場所\n自分だけ\n");
  });

  it("restore: 下書きに置きかえたら、書き方と欄の値も下書きから作り直す", () => {
    const saved = fieldsToBody(planShape, setValue(emptyValues(planShape), "s0.p0", "保存版の困りごと"));
    const draft = fieldsToBody(planShape, setValue(emptyValues(planShape), "s0.p0", "下書きの困りごと"));
    const start = initialEditorState(saved, saved, openEditorView(planShape, saved, "open"));
    const restored = editorReducer(start, { type: "restore", draft, shape: planShape });
    expect(restored.body).toBe(draft);
    expect(restored.view.mode).toBe("form");
    if (restored.view.mode !== "form") return;
    expect(restored.view.values["s0.p0"]).toBe("下書きの困りごと");
    const values = setValue(restored.view.values, "s3.p0", "自分だけ");
    const next = editorReducer(restored, { type: "formChange", values, body: formBody(planShape, values, saved) });
    expect(next.body).toContain("下書きの困りごと");
    expect(next.body).toContain("自分だけ");
  });

  it("restore: 分けられない下書きなら、まとめて書く形と N1", () => {
    const start = initialEditorState(planTemplate, null, openEditorView(planShape, planTemplate, "open"));
    const draft = "# 企画\n\n## メモ\nあ\n";
    const restored = editorReducer(start, { type: "restore", draft, shape: planShape });
    expect(restored.body).toBe(draft);
    expect(restored.view.mode).toBe("free");
    expect(restored.view.mode === "free" && restored.view.notice).toContain("「## メモ」は、ひな形にない見出しです");
  });

  it("restore: 下書きが無い・保存版と同じなら state をそのまま返す", () => {
    const start = initialEditorState(planTemplate, null, openEditorView(planShape, planTemplate, "open"));
    expect(editorReducer(start, { type: "restore", draft: null, shape: planShape })).toBe(start);
    expect(editorReducer(start, { type: "restore", draft: planTemplate, shape: planShape })).toBe(start);
  });
});

describe("書く欄に、項目ごとの欄をつなぐ", () => {
  it("保存版が無ければ、項目ごとに書く形で開き、切りかえのボタンを出す", () => {
    const html = renderEditor({ template: planTemplate });
    expect(buttonTag(html, "項目ごとに書く")).toContain('aria-pressed="true"');
    expect(buttonTag(html, "まとめて書く（今の形）")).toContain('aria-pressed="false"');
    expect(html).toMatch(/<div role="group" aria-label="書き方"/);
    // 選んだ側（左＝項目ごとに書く）に下地が来る
    expect(html).toMatch(/<div role="group" aria-label="書き方" data-on="0" class="pill-switch/);
    expect(html).toMatch(/<label[^>]*>困りごと（一文で）<\/label>/);
    expect(html).not.toContain('id="phase-body"');
    expect(html).toContain("見出しや記号は自動でつきます。それぞれの欄に、自分の言葉で書いてください");
    // お知らせの入れ物は、お知らせが無いときも先に置いておく（あとで入る文が読み上げられるように）
    expect(html).toContain('<div role="status"></div>');
    // 主ボタンは「保存」だけ
    expect(buttonTag(html, "項目ごとに書く")).not.toContain("btn-primary");
    expect(buttonTag(html, "まとめて書く（今の形）")).not.toContain("btn-primary");
  });

  it("分けられない保存版は、まとめて書く形とお知らせで開く", () => {
    const html = renderEditor({ template: planTemplate, savedBody: "# 企画\n\n## メモ\nあ\n" });
    expect(html).toMatch(/<div role="status"><p[^>]*>[^<]*まとめて書く」形で開きました[^<]*<\/p><\/div>/);
    expect(html).toMatch(/<textarea[^>]*id="phase-body"[^>]*>[^<]*## メモ/);
    expect(buttonTag(html, "まとめて書く（今の形）")).toContain('aria-pressed="true"');
  });

  it("閉じているフェーズは今の読み取り専用の textarea だけで、切りかえを出さない", () => {
    const html = renderEditor({ template: planTemplate, locked: true });
    expect(html).toMatch(/<textarea[^>]*readOnly=""/i);
    expect(html).not.toContain("書き方");
    expect(buttonTag(html, "項目ごとに書く")).toBeNull();
  });

  it("ひな形が読めなければ切りかえを出さない", () => {
    const html = renderEditor();
    expect(buttonTag(html, "項目ごとに書く")).toBeNull();
    expect(html).toContain('id="phase-body"');
  });

  it("項目ごとの形でも、字数と「保存していない変更があります」を出す", () => {
    const values = setValue(emptyValues(planShape), "s0.p0", "困りごと");
    const body = fieldsToBody(planShape, values);
    const html = renderView({ view: { mode: "form", values }, shape: planShape, body, dirty: true });
    expect(html).toContain(`${body.length}字・保存していない変更があります`);
    expect(html).toMatch(/<textarea[^>]*>困りごと<\/textarea>/);
  });

  it("保存版と違う下書きがあれば、下書きを分けて項目ごとで開く", () => {
    const draft = fieldsToBody(planShape, setValue(emptyValues(planShape), "s3.p0", "下書きの使う場所"));
    const start = initialEditorState(planTemplate, null, openEditorView(planShape, planTemplate, "open"));
    const restored = editorReducer(start, { type: "restore", draft, shape: planShape });
    const html = renderToStaticMarkup(<PhaseEditorView {...viewProps(restored, planShape, planTemplate)} />);
    expect(html).toContain("保存していない下書きがあります");
    expect(html).toContain("保存していない変更があります");
    expect(html).toMatch(/<textarea[^>]*>下書きの使う場所<\/textarea>/);
    expect(buttonTag(html, "項目ごとに書く")).toContain('aria-pressed="true"');
  });
});

describe("保存した版が一覧に出るまでのお知らせ（F2）", () => {
  const PENDING = "下の「保存した版」に出るまで、数秒かかることがあります";
  const SLOW = "下の「保存した版」が変わらないときは、ページを開き直してください";
  const AFTER_REVIEW = "下の「保存した版」に出るのは、レビューが終わってからになることがあります";
  const saving = (listed: string | null) =>
    editorReducer(editorReducer(initialEditorState("本文", null, FREE_VIEW, listed), { type: "change", body: "企画A" }), {
      type: "saveStart",
    });
  const html = (s: EditorState) => renderToStaticMarkup(<PhaseEditorView {...viewProps(s)} />);
  const statusP = (text: string) => new RegExp(`<p role="status" class="meta">${text}</p>`);

  it("保存した版が一覧に出るまで、数秒かかることを知らせる", () => {
    let s = editorReducer(saving("a"), { type: "saveDone", sent: "企画A", result: { ok: true, id: "b" } });
    expect(s.pendingListId).toBe("b");
    expect(html(s)).toMatch(statusP(PENDING));
    expect(html(s)).toContain("保存しました");
    s = editorReducer(s, { type: "listed", id: "b" });
    expect(s.pendingListId).toBeNull();
    expect(html(s)).not.toContain(PENDING);
  });

  it("はじめての保存（一覧が空）でも知らせる", () => {
    const s = editorReducer(saving(null), { type: "saveDone", sent: "企画A", result: { ok: true, id: "b" } });
    expect(html(s)).toContain(PENDING);
  });

  it("一覧の描き直しが先に届いても、お知らせは残らない", () => {
    let s = editorReducer(saving("a"), { type: "listed", id: "b" });
    s = editorReducer(s, { type: "saveDone", sent: "企画A", result: { ok: true, id: "b" } });
    expect(s.pendingListId).toBeNull();
    expect(html(s)).not.toContain(PENDING);
  });

  it("同じ本文で保存したとき（最新の版の id が返る）は、お知らせを出さない", () => {
    const s = editorReducer(saving("a"), { type: "saveDone", sent: "企画A", result: { ok: true, id: "a" } });
    expect(html(s)).not.toContain(PENDING);
  });

  it("保存に失敗したら、お知らせを出さない", () => {
    const s = editorReducer(saving("a"), { type: "saveDone", sent: "企画A", result: { ok: false, message: "x" } });
    expect(s.pendingListId).toBeNull();
  });

  it("レビューを押しても、一覧のお知らせは消えない（レビュー中は、レビューのあとに出ると知らせる）", () => {
    let s = editorReducer(saving("a"), { type: "saveDone", sent: "企画A", result: { ok: true, id: "b" } });
    s = editorReducer(s, { type: "reviewStart" });
    expect(html(s)).toMatch(statusP(AFTER_REVIEW));
    expect(html(s)).not.toContain(PENDING);
    s = editorReducer(s, { type: "reviewDone", outcome: { review: { status: "unavailable", message: "x" } } });
    expect(html(s)).toContain(PENDING);
  });

  it("同じ一覧が届いても、state はそのまま", () => {
    const s = saving("a");
    expect(editorReducer(s, { type: "listed", id: "a" })).toBe(s);
  });

  it("15秒たっても一覧に出なければ、開き直すように知らせる", () => {
    vi.useFakeTimers();
    try {
      let s = editorReducer(saving("a"), { type: "saveDone", sent: "企画A", result: { ok: true, id: "b" } });
      const dispatch = (a: EditorAction) => (s = editorReducer(s, a));
      const stop = scheduleListSlow("b", dispatch);
      vi.advanceTimersByTime(LIST_SLOW_MS - 1);
      expect(s.listSlow).toBe(false);
      vi.advanceTimersByTime(1);
      expect(s.listSlow).toBe(true);
      expect(html(s)).toMatch(statusP(SLOW));
      expect(html(s)).not.toContain(PENDING);
      stop();
      // 一覧に出たら消える
      s = editorReducer(s, { type: "listed", id: "b" });
      expect(s.listSlow).toBe(false);
      expect(html(s)).not.toContain(SLOW);

      // 止めたら知らせない・古い id の知らせは無視する
      let t = editorReducer(saving("a"), { type: "saveDone", sent: "企画A", result: { ok: true, id: "c" } });
      const stop2 = scheduleListSlow("c", (a) => (t = editorReducer(t, a)));
      stop2();
      vi.advanceTimersByTime(LIST_SLOW_MS);
      expect(t.listSlow).toBe(false);
      expect(editorReducer(t, { type: "listSlow", id: "old" })).toBe(t);
    } finally {
      vi.useRealTimers();
    }
  });

  it("「保存しました」のあとに、一覧のお知らせを出す", () => {
    const s = editorReducer(saving("a"), { type: "saveDone", sent: "企画A", result: { ok: true, id: "b" } });
    const out = html(s);
    expect(out.indexOf("保存しました")).toBeLessThan(out.indexOf(PENDING));
  });

  it("レビュー中は、開き直すようには知らせない（待っているレビューが消えるため）", () => {
    let s = editorReducer(saving("a"), { type: "saveDone", sent: "企画A", result: { ok: true, id: "b" } });
    s = editorReducer(s, { type: "reviewStart" });
    // レビュー中に届いた知らせは無視する
    expect(editorReducer(s, { type: "listSlow", id: "b" })).toBe(s);
    expect(html(s)).not.toContain(SLOW);
    // 先に「開き直して」が出ていても、レビューを押したら引っこめる
    let t = editorReducer(saving("a"), { type: "saveDone", sent: "企画A", result: { ok: true, id: "b" } });
    t = editorReducer(t, { type: "listSlow", id: "b" });
    expect(html(t)).toContain(SLOW);
    t = editorReducer(t, { type: "reviewStart" });
    expect(t.listSlow).toBe(false);
    expect(html(t)).not.toContain(SLOW);
    expect(html(t)).toContain(AFTER_REVIEW);
  });

  it("保存のすぐあとのレビュー（F1 の待ち）が 15 秒をこえても、レビュー中は「開き直して」を出さない", async () => {
    vi.useFakeTimers();
    try {
      let answerReview!: (v: Awaited<ReturnType<typeof reviewArtifact>>) => void;
      let answerSave!: (v: Awaited<ReturnType<typeof saveArtifact>>) => void;
      vi.mocked(saveArtifact).mockImplementation(() => new Promise((r) => (answerSave = r)));
      vi.mocked(reviewArtifact).mockImplementation(() => new Promise((r) => (answerReview = r)));
      let s = initialEditorState("本文", null, FREE_VIEW, "a");
      // PhaseEditor の effect と同じく、pendingListId か「レビュー中か」が変わったら時計をかけ直す
      let stop: (() => void) | undefined;
      let deps = "";
      const dispatch = (a: EditorAction) => {
        s = editorReducer(s, a);
        const next = `${s.pendingListId}|${s.busy === "review"}`;
        if (next === deps) return;
        deps = next;
        stop?.();
        stop = startListSlowTimer(s, dispatch);
      };
      const refs = {
        body: { current: "企画A" },
        saved: { current: null as string | null },
        busy: { current: null as "save" | "review" | null },
        reviewQueued: { current: false },
      };
      const h = editorHandlers({ phase: "plan", draftKeyName: draftKey("u1", "plan"), reviewMax: REVIEW_BODY_MAX, refs, dispatch, flushDraft: () => {} });
      dispatch({ type: "change", body: "企画A" });
      const saving = h.onSave();
      await h.onReview(); // 保存中に押す → 保存のあと続けて頼む
      answerSave({ ok: true, id: "b" });
      await vi.advanceTimersByTimeAsync(0);
      expect(reviewArtifact).toHaveBeenCalledTimes(1);
      expect(s.busy).toBe("review");
      expect(html(s)).toContain(AFTER_REVIEW);
      // レビューが 15 秒をこえても、開き直すようには言わない
      await vi.advanceTimersByTimeAsync(LIST_SLOW_MS + 5_000);
      expect(s.listSlow).toBe(false);
      expect(html(s)).not.toContain(SLOW);
      // レビューが終わったら、そこから数え直す
      answerReview({ ok: true, review: { status: "unavailable", message: "いまは無理" } });
      await saving;
      expect(s.busy).toBeNull();
      expect(html(s)).toContain(PENDING);
      await vi.advanceTimersByTimeAsync(LIST_SLOW_MS - 1);
      expect(html(s)).not.toContain(SLOW);
      await vi.advanceTimersByTimeAsync(1);
      expect(html(s)).toContain(SLOW);
      stop?.();
    } finally {
      vi.useRealTimers();
    }
  });

  it("15秒は LIST_SLOW_MS", () => {
    expect(LIST_SLOW_MS).toBe(15_000);
  });
});

describe("レビューの回数（F5）", () => {
  const LIMIT = "AI のレビューは、企画〜振り返りを合わせて1日20回までです。「AI に相談」の回数とは別に数えます";
  it("レビューの回数の上限と、相談とは別に数えることを出す", () => {
    const html = renderView({ reviewDailyLimit: 20 });
    expect(html).toMatch(new RegExp(`<p class="meta">${LIMIT}</p>`));
    // ボタンの下に出す
    expect(html.indexOf("AI にレビューしてもらう")).toBeLessThan(html.indexOf(LIMIT));
    expect(renderEditor()).toContain(LIMIT);
    // 閉じているフェーズでは出さない（ボタンが無い）
    expect(renderView({ reviewDailyLimit: 20, locked: true })).not.toContain(LIMIT);
  });

  it("振り返り（「AI に相談」が無い画面）では、相談の文を付けない", () => {
    const html = renderEditor({ phase: "retro" });
    expect(html).toContain("AI のレビューは、企画〜振り返りを合わせて1日20回までです<");
    expect(html).not.toContain("「AI に相談」の回数とは別に数えます");
  });
});
