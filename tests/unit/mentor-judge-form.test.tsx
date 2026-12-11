import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const judgeCriterion = vi.fn<(...args: unknown[]) => Promise<{ ok: true }>>(async () => ({ ok: true }));
vi.mock("@/app/mentor/learners/[id]/actions", () => ({ judgeCriterion }));

// textarea の値を決めて、ボタンの onClick を DOM なしで呼ぶため、useState と useTransition を差しかえる
const hooks = vi.hoisted(() => ({ note: "", saved: false, direct: false, sets: [] as unknown[] }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: ((init: unknown) => {
      if (!hooks.direct) return actual.useState(init);
      // JudgeForm で文字列から始まる useState は textarea の値（note）だけ、真偽値は「保存しました」だけ
      const value = typeof init === "string" ? hooks.note : typeof init === "boolean" ? hooks.saved : init;
      return [value, (v: unknown) => hooks.sets.push(v)];
    }) as typeof actual.useState,
    useTransition: (() => {
      if (!hooks.direct) return actual.useTransition();
      return [false, (fn: () => void) => fn()];
    }) as typeof actual.useTransition,
  };
});

const { JudgeForm } = await import("@/app/mentor/learners/[id]/judge-form");

type Current = NonNullable<Parameters<typeof JudgeForm>[0]["current"]>;

function render(current?: Current): string {
  return renderToStaticMarkup(<JudgeForm submissionId="s1" criterionId="r" text="考察" current={current} />);
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return textOf((node as ReactElement<{ children?: ReactNode }>).props?.children);
}

/** 要素の木から、文字を含むボタンを探す */
function findButton(node: ReactNode, label: string): ReactElement<{ onClick: () => void }> | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const found = findButton(n, label);
      if (found) return found;
    }
    return null;
  }
  const el = node as ReactElement<{ children?: ReactNode }>;
  if (el.type === "button" && textOf(el.props.children).includes(label)) {
    return el as unknown as ReactElement<{ onClick: () => void }>;
  }
  return findButton(el.props?.children, label);
}

beforeEach(() => {
  vi.clearAllMocks();
  hooks.direct = false;
  hooks.note = "";
  hooks.saved = false;
  hooks.sets = [];
});

describe("JudgeForm", () => {
  test("pending のとき見出しは「保留の判定」で、確認済みのボタンは無い", () => {
    const html = render({ status: "pending" });
    expect(html).toContain("保留の判定");
    expect(html).not.toContain("AI の判定を見る・直す");
    expect(html).not.toContain("確認済み");
    expect(render()).toContain("保留の判定");
  });

  test("by ai のとき見出しが「AI の判定を見る・直す」で、確認済みのボタンがある", () => {
    const html = render({ status: "violated", by: "ai", note: "保存庫の解説", aiMistakeId: "js-04-if-1" });
    expect(html).toContain("AI の判定を見る・直す");
    expect(html).toContain("AI の判定のままにする（確認済み）");
    expect(html).toContain("保存庫の解説");
    expect(html).toContain("js-04-if-1");
    expect(html).toContain(">合っている<");
    expect(html).toContain(">合っていない<");
  });

  test("by rule のとき確認済みのボタンが無く、✓／✗ のボタンはある", () => {
    const html = render({ status: "violated", by: "rule", note: "考察が書かれていません" });
    expect(html).toContain("AI の判定を見る・直す");
    expect(html).not.toContain("確認済み");
    expect(html).toContain(">合っている<");
    expect(html).toContain(">合っていない<");
    expect(html).toContain("考察が書かれていません");
  });

  test("aiCopiedFrom・aiUnknown・aiNoteReplaced の文が出る", () => {
    const html = render({
      status: "violated",
      by: "ai",
      aiCopiedFrom: "prev-id",
      aiUnknown: true,
      aiNoteReplaced: true,
    });
    expect(html).toContain("考察が前の提出と同じなので、前の判定を写しました");
    expect(html).toContain("AI のひとことが使えず、決まった文にしました");
    expect(html).toContain("保存庫に無い間違い");
    const plain = render({ status: "ok", by: "ai" });
    expect(plain).not.toContain("前の判定を写しました");
    expect(plain).not.toContain("決まった文にしました");
    expect(plain).not.toContain("保存庫に無い間違い");
  });

  test("by mentor のとき見出しが「メンターの判定を直す」で、ひとことが埋まり、AI の判定の行が出る", () => {
    const html = render({ status: "ok", by: "mentor", mentorNote: "よく書けています", aiVerdict: "violated" });
    expect(html).toContain("メンターの判定を直す");
    expect(html).not.toContain("AI の判定を見る・直す");
    expect(html).toContain("今の判定: 合っている（メンター）");
    expect(html).toMatch(/<p class="meta">AI の判定: 合っていない<\/p>/);
    expect(html).toMatch(/<textarea[^>]*>よく書けています<\/textarea>/);
    expect(html).not.toContain("確認済み");
    expect(html).toMatch(/aria-pressed="true"[^>]*>合っている</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>合っていない</);
  });

  test("by mentor で aiVerdict・mentorNote が無ければ、AI の判定の行は出ず、ひとことは空", () => {
    const html = render({ status: "violated", by: "mentor" });
    expect(html).toContain("メンターの判定を直す");
    expect(html).not.toContain("AI の判定:");
    expect(html).toMatch(/<textarea[^>]*><\/textarea>/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>合っていない</);
  });

  test("メンターの判定でないときは aria-pressed を付けない", () => {
    expect(render({ status: "violated", by: "ai" })).not.toContain("aria-pressed");
    expect(render({ status: "pending" })).not.toContain("aria-pressed");
  });

  test("保存できたら「判定を保存しました」を role=status で出す（フォームは消えないので）", async () => {
    const current: Current = { status: "ok", by: "mentor", mentorNote: "前のひとこと" };
    hooks.direct = true;
    hooks.note = "直しました";
    findButton(JudgeForm({ submissionId: "s1", criterionId: "r", text: "考察", current }), "合っていない")!.props.onClick();
    await Promise.resolve();
    await Promise.resolve();
    expect(judgeCriterion).toHaveBeenLastCalledWith("s1", "r", "violated", "直しました");
    expect(hooks.sets).toContain(true);

    expect(renderToStaticMarkup(JudgeForm({ submissionId: "s1", criterionId: "r", text: "考察", current }))).not.toContain(
      "判定を保存しました",
    );
    hooks.saved = true;
    expect(renderToStaticMarkup(JudgeForm({ submissionId: "s1", criterionId: "r", text: "考察", current }))).toContain(
      '<p role="status">判定を保存しました</p>',
    );
  });

  test("保存できなかったときは「判定を保存しました」を出さない", async () => {
    judgeCriterion.mockResolvedValueOnce({ ok: false, message: "だめ" } as never);
    hooks.direct = true;
    findButton(JudgeForm({ submissionId: "s1", criterionId: "r", text: "考察", current: { status: "pending" } }), "合っている")!.props.onClick();
    await Promise.resolve();
    await Promise.resolve();
    expect(hooks.sets).toContain("だめ");
    expect(hooks.sets).not.toContain(true);
  });

  test("確認済みのボタンは judgeCriterion に textarea の値を渡し、AI の note（current.note）は渡さない", async () => {
    const current: Current = { status: "violated", by: "ai", note: "保存庫の解説" };
    hooks.direct = true;

    hooks.note = "";
    findButton(JudgeForm({ submissionId: "s1", criterionId: "r", text: "考察", current }), "確認済み")!.props.onClick();
    await Promise.resolve();
    expect(judgeCriterion).toHaveBeenLastCalledWith("s1", "r", "violated", "");

    hooks.note = "よく書けています";
    findButton(JudgeForm({ submissionId: "s1", criterionId: "r", text: "考察", current }), "確認済み")!.props.onClick();
    await Promise.resolve();
    expect(judgeCriterion).toHaveBeenLastCalledWith("s1", "r", "violated", "よく書けています");
    expect(judgeCriterion).not.toHaveBeenCalledWith("s1", "r", "violated", "保存庫の解説");
  });
});
