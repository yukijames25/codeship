import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";
import { injectPublicShim, PUBLIC_SHIM_SCRIPT, PUBLIC_SHIM_TAG } from "@/lib/project/public-shim";
import {
  PUBLIC_FILE_HEADERS,
  PUBLIC_PAGE_HEADERS,
  publicFileResponse,
  publicNotFoundResponse,
} from "@/lib/project/public-host";

const CSP =
  "sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads; frame-ancestors 'none'";

describe("公開ページのヘッダー", () => {
  test("ファイルの応答: 共通のヘッダーに、CSP の sandbox・frame-ancestors と X-Frame-Options を足す", () => {
    expect(PUBLIC_FILE_HEADERS).toEqual({
      ...PUBLIC_PAGE_HEADERS,
      "Content-Security-Policy": CSP,
      "X-Frame-Options": "DENY",
    });
    const csp = PUBLIC_FILE_HEADERS["Content-Security-Policy"];
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).not.toContain("allow-top-navigation");
  });

  test.each([
    ["text/html; charset=utf-8", null],
    ["text/css; charset=utf-8", null],
    ["text/javascript; charset=utf-8", "*"],
  ])("%s: CSP・X-Frame-Options・nosniff など。CORS は JS だけ", (contentType, acao) => {
    const res = publicFileResponse({ body: "x", contentType });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(contentType);
    expect(res.headers.get("content-security-policy")).toBe(CSP);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBe(acao);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  test("HTML には代わりの保存先を差し込み、CSS と JS はそのまま返す", async () => {
    expect(await publicFileResponse({ body: "<!doctype html><p>a</p>", contentType: "text/html; charset=utf-8" }).text()).toBe(
      `<!doctype html>${PUBLIC_SHIM_TAG}<p>a</p>`,
    );
    expect(await publicFileResponse({ body: "p{}", contentType: "text/css; charset=utf-8" }).text()).toBe("p{}");
    expect(await publicFileResponse({ body: "<!doctype html>", contentType: "text/javascript; charset=utf-8" }).text()).toBe(
      "<!doctype html>",
    );
  });

  test("404 には sandbox と CORS を付けない（埋め込み禁止だけ）", async () => {
    const res = publicNotFoundResponse();
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Not Found");
    expect(Object.fromEntries(res.headers)).toEqual({
      "cache-control": "no-store",
      "content-security-policy": "frame-ancestors 'none'",
      "x-frame-options": "DENY",
      "content-type": "text/plain; charset=utf-8",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    });
  });
});

describe("injectPublicShim", () => {
  test("差し込むのは決まった1つの script（学習者の中身は入らない）", () => {
    expect(PUBLIC_SHIM_TAG).toBe(`<script>${PUBLIC_SHIM_SCRIPT}</script>`);
    // HTML の字句解析を狂わせる並びを含まない
    expect(PUBLIC_SHIM_SCRIPT).not.toMatch(/<\/script|<!--|<script/i);
    expect(PUBLIC_SHIM_SCRIPT.length).toBeLessThan(1200);
  });

  test.each([
    ["<!doctype html><html><head><title>t</title></head></html>", "<!doctype html>", "<html><head><title>t</title></head></html>"],
    ["<!DOCTYPE html>\n<html lang=\"ja\">", "<!DOCTYPE html>", "\n<html lang=\"ja\">"],
    ["<!DocType HTML >x", "<!DocType HTML >", "x"],
    ["﻿  <!doctype html><p>", "﻿  <!doctype html>", "<p>"],
    ["<!-- メモ --><!doctype html><p>", "<!-- メモ --><!doctype html>", "<p>"],
  ])("doctype のすぐあと: %j", (html, before, after) => {
    expect(injectPublicShim(html)).toBe(before + PUBLIC_SHIM_TAG + after);
  });

  test.each([
    "<html><head></head><body>x</body></html>",
    "<p>head も doctype もない</p>",
    "",
    "<HEAD><SCRIPT>alert(1)</SCRIPT></HEAD>",
    "<!-- 閉じないコメント <!doctype html>",
    "<!-- <!doctype html> --><p>",
    "</script><script>alert(1)</script><!doctype html>",
    "<p>本文</p><!doctype html>",
  ])("doctype が先頭に無ければ、いちばん前: %j", (html) => {
    expect(injectPublicShim(html)).toBe(PUBLIC_SHIM_TAG + html);
  });

  test("学習者の HTML は1文字も変えない", () => {
    const html = '<!doctype html><script>var s = "</script>"; </SCRIPT ><sCrIpT>x</ScRiPt><!--';
    const out = injectPublicShim(html);
    expect(out.replace(PUBLIC_SHIM_TAG, "")).toBe(html);
    expect(out.indexOf(PUBLIC_SHIM_TAG)).toBe("<!doctype html>".length);
  });
});

/** 不透明なオリジン（localStorage・sessionStorage・document.cookie が SecurityError）の window を真似る */
function opaqueWindow() {
  const fail = () => {
    throw new Error("SecurityError");
  };
  const document = {};
  Object.defineProperty(document, "cookie", { get: fail, set: fail, configurable: true });
  const window: Record<string, unknown> = { document };
  Object.defineProperty(window, "localStorage", { get: fail, configurable: true });
  Object.defineProperty(window, "sessionStorage", { get: fail, configurable: true });
  return window;
}

function runShim(window: Record<string, unknown>) {
  window.window = window;
  runInNewContext(PUBLIC_SHIM_SCRIPT, window);
  return window as {
    localStorage: Storage;
    sessionStorage: Storage;
    document: { cookie: string };
  };
}

describe("PUBLIC_SHIM_SCRIPT（公開ページの代わりの保存先）", () => {
  test("本物が使えないときは、メモリの localStorage・sessionStorage を使える", () => {
    const w = runShim(opaqueWindow());
    for (const s of [w.localStorage, w.sessionStorage]) {
      expect(s.length).toBe(0);
      expect(s.getItem("a")).toBeNull();
      s.setItem("a", 1 as unknown as string);
      s.setItem("b", { toString: () => "B" } as unknown as string);
      expect(s.getItem("a")).toBe("1");
      expect(s.getItem("b")).toBe("B");
      expect(s.length).toBe(2);
      expect(s.key(0)).toBe("a");
      expect(s.key(1)).toBe("b");
      expect(s.key(2)).toBeNull();
      s.setItem("a", "again");
      expect(s.length).toBe(2);
      s.setItem("__proto__", "p");
      expect(s.getItem("__proto__")).toBe("p");
      expect(s.getItem("toString")).toBeNull();
      s.removeItem("a");
      expect(s.getItem("a")).toBeNull();
      expect(s.key(0)).toBe("b");
      s.removeItem("nothing");
      expect(s.length).toBe(2);
      s.clear();
      expect(s.length).toBe(0);
      expect(s.getItem("b")).toBeNull();
    }
    // localStorage と sessionStorage は別
    w.localStorage.setItem("k", "L");
    expect(w.sessionStorage.getItem("k")).toBeNull();
  });

  test("document.cookie は読むと空、書いても何も起きない", () => {
    const w = runShim(opaqueWindow());
    expect(w.document.cookie).toBe("");
    w.document.cookie = "a=1";
    expect(w.document.cookie).toBe("");
  });

  test("本物が使えるときは、さわらない", () => {
    const real = { getItem: () => "real" };
    const document = { cookie: "x=1" };
    const w = runShim({ localStorage: real, sessionStorage: real, document });
    expect(w.localStorage).toBe(real);
    expect(w.sessionStorage).toBe(real);
    expect(Object.getOwnPropertyDescriptor(document, "cookie")?.value).toBe("x=1");
  });
});
