import { beforeEach, describe, expect, test, vi } from "vitest";

// projects の更新: from("projects").update(...).eq("user_id").eq("app_no").select("id")
const projectSelect = vi.fn();
const projectEqApp = vi.fn(() => ({ select: projectSelect }));
const projectEqUser = vi.fn(() => ({ eq: projectEqApp }));
const projectUpdate = vi.fn(() => ({ eq: projectEqUser }));
// profiles の読み出し: from("profiles").select("role").eq("id").maybeSingle()
const profileMaybeSingle = vi.fn();
const profileEq = vi.fn(() => ({ maybeSingle: profileMaybeSingle }));
const profileSelect = vi.fn(() => ({ eq: profileEq }));
const from = vi.fn((table: string) =>
  table === "projects" ? { update: projectUpdate } : { select: profileSelect },
);
const getUserById = vi.fn();
const generateLink = vi.fn();
const createSupabaseAdminClient = vi.fn(() => ({ from, auth: { admin: { getUserById, generateLink } } }));
const revalidatePath = vi.fn();
const requireMentor = vi.fn();

vi.mock("@/lib/auth", () => ({ requireMentor }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient }));
vi.mock("next/cache", () => ({ revalidatePath }));

const { unpublishLearnerProject, createRecoveryLink } = await import("@/app/mentor/learners/[id]/actions");

const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://site.example");
  requireMentor.mockResolvedValue({ userId: "mentor", profile: { role: "mentor" } });
  projectSelect.mockResolvedValue({ data: [{ id: "p1" }], error: null });
  profileMaybeSingle.mockResolvedValue({ data: { role: "learner" }, error: null });
  getUserById.mockResolvedValue({
    data: {
      user: {
        id: ID,
        email: "learner@example.com",
        email_confirmed_at: "2026-12-01T00:00:00Z",
        last_sign_in_at: "2026-12-05T00:00:00Z",
      },
    },
    error: null,
  });
  generateLink.mockResolvedValue({ data: { properties: { hashed_token: "tok" } }, error: null });
});

describe("unpublishLearnerProject", () => {
  test("学習者のプロジェクト（app_no = 1）の公開を止め、メンターと学習者の画面を更新する", async () => {
    expect(await unpublishLearnerProject(ID)).toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith("projects");
    expect(projectUpdate).toHaveBeenCalledWith({ public_id: null, published_version_id: null });
    expect(projectEqUser).toHaveBeenCalledWith("user_id", ID);
    expect(projectEqApp).toHaveBeenCalledWith("app_no", 1);
    expect(revalidatePath).toHaveBeenCalledWith(`/mentor/learners/${ID}`);
    expect(revalidatePath).toHaveBeenCalledWith("/development/project");
  });

  test("メンターでなければ、管理用のクライアントを作らずに止まる", async () => {
    requireMentor.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(unpublishLearnerProject(ID)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  test("uuid でない id なら何もしない", async () => {
    const result = await unpublishLearnerProject("abc");
    expect(result.ok).toBe(false);
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  test("プロジェクトが無ければ（0行）失敗を返す", async () => {
    projectSelect.mockResolvedValue({ data: [], error: null });
    const result = await unpublishLearnerProject(ID);
    expect(result.ok).toBe(false);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("DB のエラーは日本語のメッセージで ok:false", async () => {
    projectSelect.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await unpublishLearnerProject(ID)).toEqual({
      ok: false,
      message: "公開を止められませんでした。時間をおいてもう一度お試しください",
    });
  });
});

describe("createRecoveryLink", () => {
  test("招待を受けた学習者なら、登録のメールでパスワード再設定リンクを作る", async () => {
    expect(await createRecoveryLink(ID)).toEqual({
      ok: true,
      url: "https://site.example/auth/accept?token_hash=tok&type=recovery",
    });
    expect(profileEq).toHaveBeenCalledWith("id", ID);
    expect(getUserById).toHaveBeenCalledWith(ID);
    expect(generateLink).toHaveBeenCalledWith({ type: "recovery", email: "learner@example.com" });
  });

  test("まだ招待を受けていなければ、リンクを作らず招待のし直しを案内する", async () => {
    getUserById.mockResolvedValue({
      data: { user: { id: ID, email: "learner@example.com", email_confirmed_at: null, last_sign_in_at: null } },
      error: null,
    });
    const result = await createRecoveryLink(ID);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("/mentor/invite");
    expect(generateLink).not.toHaveBeenCalled();
  });

  test("学習者でない（メンター・いない）なら作らない", async () => {
    profileMaybeSingle.mockResolvedValue({ data: { role: "mentor" }, error: null });
    expect((await createRecoveryLink(ID)).ok).toBe(false);
    profileMaybeSingle.mockResolvedValue({ data: null, error: null });
    expect((await createRecoveryLink(ID)).ok).toBe(false);
    expect(getUserById).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
  });

  test("メンターでなければ、管理用のクライアントを作らずに止まる", async () => {
    requireMentor.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(createRecoveryLink(ID)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  test("uuid でない id なら何もしない", async () => {
    expect((await createRecoveryLink("abc")).ok).toBe(false);
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  test("リンクを作れなければ ok:false（メールアドレスは返さない）", async () => {
    generateLink.mockResolvedValue({ data: null, error: { status: 500, code: "unexpected" } });
    const result = await createRecoveryLink(ID);
    expect(result).toEqual({
      ok: false,
      message: "パスワード再設定リンクを作成できませんでした。時間をおいてもう一度お試しください",
    });
  });

  test("サイトの URL が無ければ作らない", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect((await createRecoveryLink(ID)).ok).toBe(false);
    expect(generateLink).not.toHaveBeenCalled();
  });
});
