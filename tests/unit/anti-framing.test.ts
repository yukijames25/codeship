import { describe, expect, test } from "vitest";
import nextConfig from "../../next.config";
import { NOT_FOUND_BODY, PUBLIC_PAGE_HEADERS, publicNotFoundResponse } from "@/lib/project/public-host";

describe("公開ページのヘッダー", () => {
  test("frame-ancestors 'none' と X-Frame-Options: DENY だけを足す（ほかの CSP 指定は無い）", () => {
    expect(PUBLIC_PAGE_HEADERS["Content-Security-Policy"]).toBe("frame-ancestors 'none'");
    expect(PUBLIC_PAGE_HEADERS["X-Frame-Options"]).toBe("DENY");
  });
  test("404 にも付く", async () => {
    const res = publicNotFoundResponse();
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(await res.text()).toBe(NOT_FOUND_BODY);
  });
});

describe("next.config の headers", () => {
  test("本体のページに埋め込み禁止を付け、/p/ は公開ページ側に任せる", async () => {
    const rules = await nextConfig.headers!();
    const rule = rules.find((r) => r.headers.some((h) => h.key === "X-Frame-Options"))!;
    const get = (k: string) => rule.headers.find((h) => h.key === k)?.value;
    expect(get("X-Frame-Options")).toBe("DENY");
    expect(get("Content-Security-Policy")).toBe("frame-ancestors 'none'");
    const re = new RegExp(`^${rule.source}$`);
    expect(re.test("/")).toBe(true);
    expect(re.test("/development/project")).toBe(true);
    expect(re.test("/portfolio")).toBe(true);
    expect(re.test("/p/abc/")).toBe(false);
    expect(re.test("/p")).toBe(false);
  });
  test("/auth/accept の既存ヘッダーは残る", async () => {
    const rules = await nextConfig.headers!();
    expect(rules.some((r) => r.source === "/auth/accept")).toBe(true);
  });
});
