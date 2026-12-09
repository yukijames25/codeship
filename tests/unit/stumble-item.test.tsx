import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";

vi.mock("@/app/stumbles/actions", () => ({ createStumble: vi.fn(), updateStumble: vi.fn() }));

const { StumbleItem } = await import("@/app/stumbles/stumble-item");

const stumble = {
  id: "s-1",
  occurredOn: "2026-12-03",
  title: "ボタンが動かない",
  whatHappened: "押しても何も起きない",
  whatTried: "",
  externalAi: "",
  resolution: "",
  resolved: false,
};

describe("StumbleItem", () => {
  test("開ける行だと分かる ▶ の印があり、押しやすい高さになっている", () => {
    const html = renderToStaticMarkup(<StumbleItem stumble={stumble} />);
    expect(html).toMatch(/<details class="group"/);
    const summary = html.match(/<summary[^>]*>([\s\S]*?)<\/summary>/);
    expect(summary).not.toBeNull();
    expect(summary![0]).toContain("min-h-11");
    expect(summary![1]).toMatch(/<span aria-hidden="true"[^>]*group-open:rotate-90[^>]*>▶<\/span>/);
    expect(summary![1]).toContain("ボタンが動かない");
    expect(html).toContain("編集");
  });

  test("「保存しました」を知らせる場所が、details の外にいつも置いてある", () => {
    const html = renderToStaticMarkup(<StumbleItem stumble={stumble} />);
    expect(html).toMatch(/<\/details><p aria-live="polite" class="text-ok empty:hidden"><\/p><\/li>$/);
  });
});
