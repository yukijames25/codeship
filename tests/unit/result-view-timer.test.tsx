import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { AiTry, Judgment } from "@/lib/grading/grade";
import { REFLECTION_GRADING, REFLECTION_RETRY_BUTTON } from "@/lib/screen-text";

// 見出しの文にもボタンの名前（［…］）が入るので、ボタンそのものを探す
const BUTTON = `>${REFLECTION_RETRY_BUTTON}</button>`;

// DOM なしで「時間がたつと描き直す」を確かめるため、useState と useEffect を小さな仕組みに差しかえる。
// 描画のあとに useEffect を実行し、setState のあとにもう一度描画すれば、画面が描き直されたのと同じになる
const h = vi.hoisted(() => ({
  on: false,
  slots: [] as unknown[],
  si: 0,
  effects: [] as { deps?: readonly unknown[]; cleanup?: () => void }[],
  ei: 0,
  pending: [] as (() => void)[],
}));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: ((init: unknown) => {
      if (!h.on) return actual.useState(init);
      const i = h.si++;
      if (!(i in h.slots)) h.slots[i] = typeof init === "function" ? (init as () => unknown)() : init;
      const set = (v: unknown) => {
        h.slots[i] = typeof v === "function" ? (v as (p: unknown) => unknown)(h.slots[i]) : v;
      };
      return [h.slots[i], set];
    }) as typeof actual.useState,
    useEffect: ((fn: () => void | (() => void), deps?: readonly unknown[]) => {
      if (!h.on) return actual.useEffect(fn, deps);
      const i = h.ei++;
      const prev = h.effects[i];
      const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps![k]));
      if (!changed) return;
      h.pending.push(() => {
        prev?.cleanup?.();
        const cleanup = fn();
        h.effects[i] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined };
      });
    }) as typeof actual.useEffect,
  };
});
// browser で hydrate が終わったあとの描き直しを確かめるので、hydrate 済みとして描く
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));

const { ResultView } = await import("@/app/assignments/[id]/result-view");

function render(el: ReactElement): string {
  h.si = 0;
  h.ei = 0;
  h.pending = [];
  const html = renderToStaticMarkup(el);
  for (const run of h.pending) run();
  return html;
}

const createdAt = "2026-12-10T03:00:00.000Z";
const T0 = Date.parse(createdAt);
const tryAt = (result: AiTry["result"]): AiTry => ({ at: createdAt, on: "2026-12-10", result });
const refl = (tries: AiTry[]): Judgment => ({
  criterionId: "r",
  condition: "考察が合っていない",
  label: "考察が合っている",
  explain: "e",
  deduct: 3,
  status: "pending",
  aiTries: tries,
});
const view = (j: Judgment) => (
  <ResultView result={{ score: 7, maxScore: 10, status: "partial", judgments: [j], createdAt }} onRetry={() => {}} />
);

describe("ResultView は状態が変わる時刻に描き直す", () => {
  beforeEach(() => {
    h.on = true;
    h.slots = [];
    h.effects = [];
    vi.useFakeTimers();
  });
  afterEach(() => {
    for (const e of h.effects) e?.cleanup?.();
    h.on = false;
    vi.useRealTimers();
  });

  test("running の行（now prop 無し・vi.useFakeTimers）: 70 秒進めると描き直してボタンが出る", () => {
    vi.setSystemTime(T0 + 5_000);
    const j = refl([tryAt("running")]);
    const first = render(view(j));
    expect(first).toContain(REFLECTION_GRADING);
    expect(first).not.toContain(BUTTON);

    vi.advanceTimersByTime(60_000);
    expect(render(view(j))).not.toContain(BUTTON);

    vi.advanceTimersByTime(10_000);
    expect(render(view(j))).toContain(BUTTON);
  });

  test("minute の行（vi.useFakeTimers）: retryAt まで進めるとボタンが出る", () => {
    vi.setSystemTime(T0 + 10_000);
    const j = refl([tryAt("rate_limited_minute")]);
    expect(render(view(j))).not.toContain(BUTTON);
    vi.advanceTimersByTime(49_000);
    expect(render(view(j))).not.toContain(BUTTON);
    vi.advanceTimersByTime(1_000);
    expect(render(view(j))).toContain(BUTTON);
  });

  test("描き直す時刻が無い状態（retry）では setTimeout を置かない", () => {
    vi.setSystemTime(T0 + 5_000);
    render(view(refl([tryAt("timeout")])));
    expect(vi.getTimerCount()).toBe(0);
  });

  test("片づけで setTimeout を消す", () => {
    vi.setSystemTime(T0 + 5_000);
    render(view(refl([tryAt("running")])));
    expect(vi.getTimerCount()).toBe(1);
    for (const e of h.effects) e?.cleanup?.();
    expect(vi.getTimerCount()).toBe(0);
  });
});
