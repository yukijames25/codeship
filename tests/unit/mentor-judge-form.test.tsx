import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const judgeCriterion = vi.fn<(...args: unknown[]) => Promise<{ ok: true }>>(async () => ({ ok: true }));
vi.mock("@/app/mentor/learners/[id]/actions", () => ({ judgeCriterion }));

// textarea の値を決めて、ボタンの onClick を DOM なしで呼ぶため、useState と useTransition を差しかえる
const hooks = vi.hoisted(() => ({ note: "", direct: false }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: ((init: unknown) => {
      if (!hooks.direct) return actual.useState(init);
      // JudgeForm で "" から始まる useState は textarea の値（note）だけ
      return [init === "" ? hooks.note : init, () => {}];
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
