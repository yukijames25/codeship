import { beforeEach, describe, expect, test, vi } from "vitest";

const generateLink = vi.fn();
const deleteUser = vi.fn(async () => ({ data: {}, error: null }));
const updateSelect = vi.fn();
const update = vi.fn(() => ({ eq: () => ({ select: updateSelect }) }));
const roleSingle = vi.fn(async (): Promise<{ data: { role: string } | null; error: { code: string } | null }> => ({
  data: { role: "learner" },
  error: null,
}));
const select = vi.fn(() => ({ eq: () => ({ maybeSingle: roleSingle }) }));
const from = vi.fn(() => ({ update, select }));

const MFA_PENDING_MESSAGE = "確認コードの入力がまだです。ページを読みなおしてください。";
const getMentorAccess = vi.fn<() => Promise<"ok" | "signed_out" | "not_mentor" | "mfa">>();
vi.mock("@/lib/auth", () => ({ getMentorAccess, MFA_PENDING_MESSAGE }));
const createSupabaseAdminClient = vi.fn(() => ({ auth: { admin: { generateLink, deleteUser } }, from }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient }));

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
  getMentorAccess.mockReset();
  getMentorAccess.mockResolvedValue("ok");
  createSupabaseAdminClient.mockClear();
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
      kind: "invite",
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

  test("登録済み（確認済み）のメールなら、パスワード再設定リンクを作る（プロフィールは変えない）", async () => {
    generateLink.mockImplementation(async ({ type }: { type: string }) =>
      type === "invite"
        ? { data: { user: null, properties: null }, error: { status: 422, code: "email_exists", message: "already registered" } }
        : {
            data: { user: { id: "user-1", created_at: "2026-11-01T00:00:00Z" }, properties: { hashed_token: "rec" } },
            error: null,
          },
    );
    const result = await createInvite(input);
    expect(result).toEqual({
      ok: true,
      kind: "recovery",
      url: "https://codeship.example.com/auth/accept?token_hash=rec&type=recovery",
    });
    expect(generateLink).toHaveBeenNthCalledWith(2, { type: "recovery", email: "learner@example.com" });
    expect(update).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  test("登録済みのメールがメンターのものなら、再設定リンクを渡さない", async () => {
    generateLink.mockImplementation(async ({ type }: { type: string }) =>
      type === "invite"
        ? { data: { user: null, properties: null }, error: { status: 422, code: "email_exists", message: "already registered" } }
        : {
            data: { user: { id: "mentor-1", created_at: "2026-11-01T00:00:00Z" }, properties: { hashed_token: "rec" } },
            error: null,
          },
    );
    roleSingle.mockResolvedValueOnce({ data: { role: "mentor" }, error: null });
    const result = await createInvite(input);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("token_hash");
    expect(update).not.toHaveBeenCalled();
  });

  test("パスワード再設定リンクも作れなければ ok:false（ユーザーは消さない）", async () => {
    generateLink.mockImplementation(async ({ type }: { type: string }) =>
      type === "invite"
        ? { data: { user: null, properties: null }, error: { status: 422, code: "email_exists" } }
        : { data: { user: null, properties: null }, error: { status: 500, code: "unexpected_failure" } },
    );
    const result = await createInvite(input);
    expect(result.ok).toBe(false);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  test("ログインが切れていたら redirect せず、ログイン切れのメッセージで ok:false", async () => {
    getMentorAccess.mockResolvedValue("signed_out");
    const result = await createInvite(input);
    expect(result).toEqual({ ok: false, message: "ログインが切れました。もう一度ログインしてください" });
    expect(generateLink).not.toHaveBeenCalled();
  });

  test("メンターでなければ ok:false（リンクを作らない）", async () => {
    getMentorAccess.mockResolvedValue("not_mentor");
    const result = await createInvite(input);
    expect(result.ok).toBe(false);
    expect(generateLink).not.toHaveBeenCalled();
  });

  test("確認コードの入力がまだ（mfa）なら ok:false。service role のクライアントを作らない", async () => {
    getMentorAccess.mockResolvedValue("mfa");
    const result = await createInvite(input);
    expect(result).toEqual({ ok: false, message: MFA_PENDING_MESSAGE });
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
  });

  test("不正な入力は generateLink を呼ばずに ok:false", async () => {
    const result = await createInvite({ ...input, email: "x" });
    expect(result.ok).toBe(false);
    expect(generateLink).not.toHaveBeenCalled();
  });
});
