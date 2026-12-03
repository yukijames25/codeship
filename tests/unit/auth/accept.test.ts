import { beforeEach, describe, expect, test, vi } from "vitest";

const verifyOtp = vi.fn();
const createSupabaseServerClient = vi.fn(async () => ({ auth: { verifyOtp } }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("next/navigation", () => ({ redirect }));

const { acceptInvite } = await import("@/app/auth/accept/actions");
const { default: AcceptPage } = await import("@/app/auth/accept/page");

const INVALID = "招待リンクが無効か期限切れです。メンターに新しいリンクをもらってください";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  verifyOtp.mockReset();
  createSupabaseServerClient.mockClear();
  redirect.mockClear();
});

describe("GET /auth/accept（ページの表示）", () => {
  test("表示するだけでは Supabase に触れず、verifyOtp を呼ばない", async () => {
    await AcceptPage({ searchParams: Promise.resolve({ token_hash: "abc", type: "invite" }) });
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  test("token_hash が無くても verifyOtp を呼ばない", async () => {
    await AcceptPage({ searchParams: Promise.resolve({}) });
    expect(verifyOtp).not.toHaveBeenCalled();
  });
});

describe("acceptInvite（招待を受けるボタン）", () => {
  test("成功したら固定パス /auth/set-password へ", async () => {
    verifyOtp.mockResolvedValue({ data: {}, error: null });
    await expect(acceptInvite({ message: null }, form({ token_hash: "abc" }))).rejects.toThrow(
      "REDIRECT:/auth/set-password",
    );
    expect(verifyOtp).toHaveBeenCalledWith({ type: "invite", token_hash: "abc" });
  });

  test("フォームに別の行き先や type があっても無視する", async () => {
    verifyOtp.mockResolvedValue({ data: {}, error: null });
    await expect(
      acceptInvite({ message: null }, form({ token_hash: "abc", type: "recovery", next: "https://evil.example" })),
    ).rejects.toThrow("REDIRECT:/auth/set-password");
    expect(verifyOtp).toHaveBeenCalledWith({ type: "invite", token_hash: "abc" });
  });

  test("verifyOtp が失敗したら無効メッセージ", async () => {
    verifyOtp.mockResolvedValue({ data: {}, error: { message: "expired" } });
    expect(await acceptInvite({ message: null }, form({ token_hash: "abc" }))).toEqual({ message: INVALID });
    expect(redirect).not.toHaveBeenCalled();
  });

  test("token_hash が無ければ verifyOtp を呼ばずに無効メッセージ", async () => {
    expect(await acceptInvite({ message: null }, form({}))).toEqual({ message: INVALID });
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  test("クライアント作成で例外が出ても無効メッセージ", async () => {
    createSupabaseServerClient.mockRejectedValueOnce(new Error("env"));
    expect(await acceptInvite({ message: null }, form({ token_hash: "abc" }))).toEqual({ message: INVALID });
  });
});
