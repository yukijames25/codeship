import { describe, expect, test } from "vitest";
import { CANNOT_REACH_SERVER, WRONG_CREDENTIALS, loginErrorMessage } from "@/lib/login-error";

describe("loginErrorMessage", () => {
  test("invalid_credentials はメールアドレスかパスワードの間違い", () => {
    expect(loginErrorMessage({ code: "invalid_credentials", status: 400 })).toBe(WRONG_CREDENTIALS);
  });

  test("code が無く status 400 なら間違い扱い", () => {
    expect(loginErrorMessage({ status: 400 })).toBe(WRONG_CREDENTIALS);
  });

  test("通信失敗（status 0）や 5xx はつながらない扱い", () => {
    expect(loginErrorMessage({ status: 0 })).toBe(CANNOT_REACH_SERVER);
    expect(loginErrorMessage({ status: 503 })).toBe(CANNOT_REACH_SERVER);
    expect(loginErrorMessage({})).toBe(CANNOT_REACH_SERVER);
  });

  test("invalid_credentials 以外の code は status 400 でもつながらない扱い", () => {
    expect(loginErrorMessage({ code: "over_request_rate_limit", status: 429 })).toBe(CANNOT_REACH_SERVER);
    expect(loginErrorMessage({ code: "unexpected_failure", status: 400 })).toBe(CANNOT_REACH_SERVER);
  });
});
