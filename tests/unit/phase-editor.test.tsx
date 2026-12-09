import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/development/actions", () => ({ saveArtifact: vi.fn(), reviewArtifact: vi.fn() }));

import { reviewArtifact, saveArtifact } from "@/app/development/actions";
import {
  PhaseEditor,
  PhaseEditorView,
  editorReducer,
  editorViewState,
  initialEditorBody,
  initialEditorState,
  type EditorState,
  reviewIfReady,
  saveAndClearDraft,
  type PhaseEditorViewProps,
} from "@/app/development/[phase]/phase-editor";
import { REVIEW_BODY_MAX } from "@/lib/development";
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
      onChange={() => {}}
      onSave={() => {}}
      onReview={() => {}}
      {...props}
    />,
  );
}

function viewProps(s: EditorState): PhaseEditorViewProps {
  return {
    ...editorViewState(s, "# ひな形"),
    locked: false,
    criteria,
    onChange: () => {},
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
    s = editorReducer(s, { type: "reviewRequest", max: REVIEW_BODY_MAX });
    expect(s.busy).toBe("review");
    let html = renderToStaticMarkup(<PhaseEditorView {...viewProps(s)} />);
    expect(buttonTag(html, "保存")).toContain("disabled");
    expect(buttonTag(html, "AI にレビューしてもらう")).toContain("disabled");
    expect(html).toContain("レビュー中…（30秒ほどかかることがあります）");

    // レビュー中にもう一度押しても、保存を押しても変わらない
    expect(editorReducer(s, { type: "reviewRequest", max: REVIEW_BODY_MAX })).toBe(s);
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
    const blocked = editorReducer(dirty, { type: "reviewRequest", max: REVIEW_BODY_MAX });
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
});
