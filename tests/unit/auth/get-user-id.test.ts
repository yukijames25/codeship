import { beforeEach, describe, expect, test, vi } from "vitest";

const getUser = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser } }) }));
vi.mock("next/navigation", () => ({ redirect, notFound: vi.fn() }));

const { getUserIdOrNull } = await import("@/lib/auth");

beforeEach(() => {
  getUser.mockReset();
  redirect.mockClear();
});

describe("getUserIdOrNull", () => {
  test("ログイン中ならユーザー ID", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    expect(await getUserIdOrNull()).toBe("user-1");
  });

  test("未ログインなら null（redirect しない）", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "Auth session missing" } });
    expect(await getUserIdOrNull()).toBeNull();
    expect(redirect).not.toHaveBeenCalled();
  });
});
