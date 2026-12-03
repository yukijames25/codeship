import { describe, expect, test } from "vitest";
import { markRenderSeen } from "@/lib/render-once";

describe("markRenderSeen", () => {
  test("初めての ID は false、同じ ID の2回目以降は true（戻る・進むで使い回された描画）", () => {
    expect(markRenderSeen("r-1")).toBe(false);
    expect(markRenderSeen("r-1")).toBe(true);
    expect(markRenderSeen("r-1")).toBe(true);
    expect(markRenderSeen("r-2")).toBe(false);
  });
});
