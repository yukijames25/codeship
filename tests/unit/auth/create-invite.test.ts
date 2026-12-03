import { beforeEach, describe, expect, test, vi } from "vitest";

const generateLink = vi.fn();
const deleteUser = vi.fn(async () => ({ data: {}, error: null }));
const updateSelect = vi.fn();
const update = vi.fn(() => ({ eq: () => ({ select: updateSelect }) }));
const from = vi.fn(() => ({ update }));

vi.mock("@/lib/auth", () => ({ requireMentor: vi.fn(async () => ({ userId: "mentor" })) }));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({ auth: { admin: { generateLink, deleteUser } }, from }),
}));

const { createInvite } = await import("@/app/mentor/invite/actions");

const input = {
  email: "learner@example.com",
  displayName: "新しい名前",
  purpose: "job_hunting" as const,
  startDate: "2026-12-03",
};

function linkResult(createdAt: string) {
  return {
    data: {
      user: { id: "user-1", created_at: createdAt },
      properties: { hashed_token: "hash" },
    },
    error: null,
  };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://codeship.example.com");
  generateLink.mockReset();
  deleteUser.mockClear();
  update.mockClear();
  updateSelect.mockReset();
});

describe("createInvite", () => {
  test("成功時: display_name・purpose・日付を更新して URL を返す", async () => {
    generateLink.mockResolvedValue(linkResult(new Date().toISOString()));
    updateSelect.mockResolvedValue({ data: [{ id: "user-1" }], error: null });
    const result = await createInvite(input);
    expect(result).toEqual({
      ok: true,
      url: "https://codeship.example.com/auth/accept?token_hash=hash&type=invite",
    });
    expect(update).toHaveBeenCalledWith({
      display_name: "新しい名前",
      purpose: "job_hunting",
      start_date: "2026-12-03",
      target_end_date: "2027-02-01",
    });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  test("更新が0行なら失敗。この呼び出しで作ったユーザーは消す", async () => {
    generateLink.mockResolvedValue(linkResult(new Date().toISOString()));
    updateSelect.mockResolvedValue({ data: [], error: null });
    const result = await createInvite(input);
    expect(result.ok).toBe(false);
    expect(deleteUser).toHaveBeenCalledWith("user-1");
  });

  test("既存の未確認ユーザー（以前に作られた）は更新に失敗しても消さない", async () => {
    generateLink.mockResolvedValue(linkResult(new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString()));
    updateSelect.mockResolvedValue({ data: null, error: { code: "XX000" } });
    const result = await createInvite(input);
    expect(result.ok).toBe(false);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  test("不正な入力は generateLink を呼ばずに ok:false", async () => {
    const result = await createInvite({ ...input, email: "x" });
    expect(result.ok).toBe(false);
    expect(generateLink).not.toHaveBeenCalled();
  });
});
