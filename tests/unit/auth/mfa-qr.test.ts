import { describe, expect, test } from "vitest";
import { qrSvgDataUrl } from "@/lib/mfa-enroll";

const svg = "<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0h1v1H0z'/></svg>";

describe("qrSvgDataUrl", () => {
  test("supabase-js が頭に付けた data: を二重にしない", () => {
    const url = qrSvgDataUrl(`data:image/svg+xml;utf-8,${svg}`);
    expect(url).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    expect(url.match(/data:/g)).toHaveLength(1);
  });

  test("頭が無い SVG もそのままエンコードする", () => {
    expect(qrSvgDataUrl(svg)).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  });

  test("できた URL をデコードすると元の SVG に戻る", () => {
    const url = qrSvgDataUrl(`data:image/svg+xml;utf-8,${svg}`);
    expect(decodeURIComponent(url.slice(url.indexOf(",") + 1))).toBe(svg);
  });
});

describe("safeOtpauthUri", () => {
  test("otpauth://totp/ で始まる URI だけをリンクにする", async () => {
    const { safeOtpauthUri } = await import("@/lib/mfa-enroll");
    expect(safeOtpauthUri("otpauth://totp/codeship:m?secret=AAAA&issuer=codeship")).toBe(
      "otpauth://totp/codeship:m?secret=AAAA&issuer=codeship",
    );
    expect(safeOtpauthUri("javascript:alert(1)")).toBeNull();
    expect(safeOtpauthUri("otpauth://x")).toBeNull();
    expect(safeOtpauthUri(undefined)).toBeNull();
  });
});
