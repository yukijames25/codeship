import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BasicsDone, developmentEntry, EnterDevelopmentButton } from "@/app/enter-development";

describe("ホームの開発期の入口", () => {
  it("全部出したら、主ボタン「開発期へ進む →」で /development/start へ", () => {
    const html = renderToStaticMarkup(<BasicsDone />);
    expect(html).toContain("基礎期の課題はすべて提出しました");
    expect(html).toContain("次は開発期です。自分で作るアプリの企画から書きます");
    expect(html).toMatch(/<a[^>]*href="\/development\/start"[^>]*class="btn btn-primary"|<a[^>]*class="btn btn-primary"[^>]*href="\/development\/start"/);
    expect(html).toContain('開発期へ進む<span aria-hidden="true"> →</span>');
  });

  it("未提出があるうちは、副ボタン「開発期へ進む」", () => {
    const html = renderToStaticMarkup(<EnterDevelopmentButton />);
    expect(html).toContain('href="/development/start"');
    expect(html).toContain("btn-secondary");
    expect(html).not.toContain("btn-primary");
    expect(html).toContain("開発期へ進む");
    expect(html).not.toContain("→");
  });

  it("入口の出し分け: 全部出したら主ボタン、未提出があれば副ボタン、開発期では出さない", () => {
    expect(developmentEntry(false, false)).toBe("primary");
    expect(developmentEntry(false, true)).toBe("secondary");
    expect(developmentEntry(true, false)).toBeNull();
    expect(developmentEntry(true, true)).toBeNull();
  });
});
