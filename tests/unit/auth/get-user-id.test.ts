import { beforeEach, describe, expect, test, vi } from "vitest";

const getUser = vi.fn();
const single = vi.fn();
const from = vi.fn(() => ({ select: () => ({ eq: () => ({ single }) }) }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser }, from }) }));
vi.mock("next/navigation", () => ({ redirect, notFound: vi.fn() }));

const { getUserIdOrNull, getUserRoleOrNull } = await import("@/lib/auth");

beforeEach(() => {
  getUser.mockReset();
  single.mockReset();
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

describe("getUserRoleOrNull", () => {
  test("ログイン中ならユーザー ID と役割", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    single.mockResolvedValue({ data: { role: "mentor" }, error: null });
    expect(await getUserRoleOrNull()).toEqual({ userId: "user-1", role: "mentor" });
  });

  test("未ログインなら null（redirect しない）", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "Auth session missing" } });
    expect(await getUserRoleOrNull()).toBeNull();
    expect(single).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  test("プロフィールが読めなければ null", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    single.mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    expect(await getUserRoleOrNull()).toBeNull();
  });
});
