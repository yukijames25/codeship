import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/development/actions", () => ({ saveArtifact: vi.fn(), reviewArtifact: vi.fn() }));

import { reviewArtifact, saveArtifact } from "@/app/development/actions";
import {
  PhaseEditor,
  PhaseEditorView,
  initialEditorBody,
  reviewIfReady,
  saveAndClearDraft,
  type PhaseEditorViewProps,
} from "@/app/development/[phase]/phase-editor";
import { REVIEW_BODY_MAX } from "@/lib/development";
import { draftKey, readDraft, writeDraft } from "@/lib/phase-draft";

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
    await expect(saveAndClearDraft("plan", "新しい本文", key)).resolves.toEqual({ ok: true, id: "a1" });
    expect(saveArtifact).toHaveBeenCalledWith("plan", "新しい本文");
    expect(readDraft(key)).toBeNull();

    // 保存できなかったときは下書きを残す
    writeDraft(key, "まだの本文");
    vi.mocked(saveArtifact).mockResolvedValue({ ok: false, message: "保存できませんでした" });
    await saveAndClearDraft("plan", "まだの本文", key);
    expect(readDraft(key)).toBe("まだの本文");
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
