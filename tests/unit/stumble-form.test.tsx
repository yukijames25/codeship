import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/stumbles/actions", () => ({ createStumble: vi.fn(), updateStumble: vi.fn() }));

const { EXTERNAL_AI_HELP, StumbleForm } = await import("@/app/stumbles/stumble-form");

const initial = {
  occurredOn: "2026-01-01",
  title: "",
  whatHappened: "",
  whatTried: "",
  externalAi: "",
  resolution: "",
  resolved: false,
};

describe("StumbleForm", () => {
  it("外部の AI の欄だけに使い方の約束を出し、入力欄の説明にする。見出しは変えない", () => {
    const html = renderToStaticMarkup(<StumbleForm initial={initial} />);
    expect(html).toContain("ChatGPT など外部のAIに聞いたこと（あれば）");
    const id = html.match(new RegExp(`<p id="([^"]*)" class="[^"]*">${EXTERNAL_AI_HELP}</p>`))?.[1];
    expect(id).toMatch(/externalAi-help$/);
    expect(html.match(/aria-describedby="/g)).toHaveLength(1);
    expect(html).toMatch(new RegExp(`<textarea[^>]*id="[^"]*-externalAi"[^>]*aria-describedby="${id}"`));
  });
});
