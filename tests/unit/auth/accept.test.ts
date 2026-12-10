import { beforeEach, describe, expect, test, vi } from "vitest";

const verifyOtp = vi.fn();
const getUser = vi.fn();
const signOut = vi.fn(async () => ({ error: null }));
const createSupabaseServerClient = vi.fn(async () => ({ auth: { verifyOtp, getUser, signOut } }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("next/navigation", () => ({ redirect }));

const { acceptInvite, logoutBeforeAccept } = await import("@/app/auth/accept/actions");
const { default: AcceptPage } = await import("@/app/auth/accept/page");

const INVALID = "招待リンクが無効か期限切れです。メンターに新しいリンクをもらってください";
const INVALID_RECOVERY = "パスワード再設定リンクが無効か期限切れです。メンターに新しいリンクをもらってください";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

/** React 要素を JSON にして、表示される文字が含まれるかを見る */
function text(node: unknown): string {
  return JSON.stringify(node);
}

beforeEach(() => {
  verifyOtp.mockReset();
  getUser.mockReset();
  getUser.mockResolvedValue({ data: { user: null }, error: { message: "Auth session missing" } });
  signOut.mockClear();
  createSupabaseServerClient.mockClear();
  redirect.mockClear();
});

describe("GET /auth/accept（ページの表示）", () => {
  test("表示するだけでは verifyOtp を呼ばない（トークンを使わない）", async () => {
    await AcceptPage({ searchParams: Promise.resolve({ token_hash: "abc", type: "invite" }) });
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  test("token_hash が無ければ Supabase に触れず、verifyOtp も呼ばない", async () => {
    await AcceptPage({ searchParams: Promise.resolve({}) });
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  test("type=recovery ならパスワード再設定の文言にする", async () => {
    const page = await AcceptPage({ searchParams: Promise.resolve({ token_hash: "abc", type: "recovery" }) });
    expect(text(page)).toContain("パスワードの再設定");
  });

  test("招待のときは、学習はパソコンで進めると伝える（パスワード再設定では出さない）", async () => {
    const invite = await AcceptPage({ searchParams: Promise.resolve({ token_hash: "abc", type: "invite" }) });
    expect(text(invite)).toContain("パソコン");
    const recovery = await AcceptPage({ searchParams: Promise.resolve({ token_hash: "abc", type: "recovery" }) });
    expect(text(recovery)).not.toContain("パソコン");
  });

  test("誰かがログイン中なら、ボタンの代わりに注意とログアウトを出す", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "m", email: "mentor@example.com" } }, error: null });
    const page = await AcceptPage({ searchParams: Promise.resolve({ token_hash: "abc", type: "invite" }) });
    const t = text(page);
    expect(t).toContain("mentor@example.com");
    expect(t).toContain("ログイン中");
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

  test("type=recovery なら recovery で確かめて、同じく /auth/set-password へ", async () => {
    verifyOtp.mockResolvedValue({ data: {}, error: null });
    await expect(
      acceptInvite({ message: null }, form({ token_hash: "abc", type: "recovery", next: "https://evil.example" })),
    ).rejects.toThrow("REDIRECT:/auth/set-password");
    expect(verifyOtp).toHaveBeenCalledWith({ type: "recovery", token_hash: "abc" });
  });

  test("想定外の type や行き先は無視する（invite として確かめ、固定パスへ）", async () => {
    verifyOtp.mockResolvedValue({ data: {}, error: null });
    await expect(
      acceptInvite({ message: null }, form({ token_hash: "abc", type: "magiclink", next: "https://evil.example" })),
    ).rejects.toThrow("REDIRECT:/auth/set-password");
    expect(verifyOtp).toHaveBeenCalledWith({ type: "invite", token_hash: "abc" });
  });

  test("verifyOtp が失敗したら無効メッセージ", async () => {
    verifyOtp.mockResolvedValue({ data: {}, error: { message: "expired" } });
    expect(await acceptInvite({ message: null }, form({ token_hash: "abc" }))).toEqual({ message: INVALID });
    expect(redirect).not.toHaveBeenCalled();
  });

  test("再設定リンクの失敗は再設定用のメッセージ", async () => {
    verifyOtp.mockResolvedValue({ data: {}, error: { message: "expired" } });
    expect(await acceptInvite({ message: null }, form({ token_hash: "abc", type: "recovery" }))).toEqual({
      message: INVALID_RECOVERY,
    });
  });

  test("token_hash が無ければ verifyOtp を呼ばずに無効メッセージ", async () => {
    expect(await acceptInvite({ message: null }, form({}))).toEqual({ message: INVALID });
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  test("クライアント作成で例外が出ても無効メッセージ", async () => {
    createSupabaseServerClient.mockRejectedValueOnce(new Error("env"));
    expect(await acceptInvite({ message: null }, form({ token_hash: "abc" }))).toEqual({ message: INVALID });
  });

  test("誰かがログイン中ならトークンを使わない（アカウントが入れ替わらないように）", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "m", email: "mentor@example.com" } }, error: null });
    const result = await acceptInvite({ message: null }, form({ token_hash: "abc" }));
    expect(result.message).toContain("ログイン中");
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("logoutBeforeAccept", () => {
  test("ログアウトして、同じリンクの確認画面（固定パス）に戻る", async () => {
    await expect(logoutBeforeAccept(form({ token_hash: "a+b&c", type: "recovery", next: "https://evil.example" }))).rejects.toThrow(
      "REDIRECT:/auth/accept?token_hash=a%2Bb%26c&type=recovery",
    );
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  test("想定外の type は invite にする", async () => {
    await expect(logoutBeforeAccept(form({ token_hash: "t", type: "evil" }))).rejects.toThrow(
      "REDIRECT:/auth/accept?token_hash=t&type=invite",
    );
  });
});
