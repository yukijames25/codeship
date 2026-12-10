import { describe, expect, it } from "vitest";
import { rateLimitScope } from "@/lib/review/rate-limit";

const h = (v?: string) => new Headers(v === undefined ? {} : { "retry-after": v });

describe("rateLimitScope（429 の retry-after から、1 分の枠か 1 日の枠かを決める）", () => {
  it("ヘッダーが無い・読めないときは 1 分の枠とみなす", () => {
    expect(rateLimitScope(h())).toBe("minute");
    expect(rateLimitScope(h("abc"))).toBe("minute");
    expect(rateLimitScope(h(""))).toBe("minute");
  });

  it("120 秒以下なら minute、それより長ければ day", () => {
    expect(rateLimitScope(h("7"))).toBe("minute");
    expect(rateLimitScope(h("2.5"))).toBe("minute");
    expect(rateLimitScope(h("120"))).toBe("minute");
    expect(rateLimitScope(h("121"))).toBe("day");
    expect(rateLimitScope(h("3600"))).toBe("day");
  });

  it("日時の形でも読む", () => {
    const now = Date.parse("2026-12-10T00:00:00Z");
    expect(rateLimitScope(h("Thu, 10 Dec 2026 00:01:00 GMT"), now)).toBe("minute");
    expect(rateLimitScope(h("Thu, 10 Dec 2026 03:00:00 GMT"), now)).toBe("day");
  });
});
