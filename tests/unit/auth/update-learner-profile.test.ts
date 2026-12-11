import { beforeEach, describe, expect, test, vi } from "vitest";
import { learnerProfileInputSchema } from "@/lib/invite";

const select = vi.fn();
const eqRole = vi.fn(() => ({ select }));
const eqId = vi.fn(() => ({ eq: eqRole }));
const update = vi.fn(() => ({ eq: eqId }));
const from = vi.fn(() => ({ update }));
const createSupabaseAdminClient = vi.fn(() => ({ from }));
const revalidatePath = vi.fn();
const requireMentor = vi.fn();

vi.mock("@/lib/auth", () => ({ requireMentor }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient }));
vi.mock("next/cache", () => ({ revalidatePath }));

const { updateLearnerProfile } = await import("@/app/mentor/learners/[id]/actions");

const ID = "11111111-1111-4111-8111-111111111111";
const input = { id: ID, purpose: "other" as const, startDate: "2026-12-09", targetEndDate: "2027-02-07" };

beforeEach(() => {
  vi.clearAllMocks();
  requireMentor.mockResolvedValue({ userId: "mentor", profile: { role: "mentor" } });
  select.mockResolvedValue({ data: [{ id: ID }], error: null });
});

describe("learnerProfileInputSchema", () => {
  test("正しい入力は通る。日付は null でもよい", () => {
    expect(learnerProfileInputSchema.safeParse(input).success).toBe(true);
    expect(learnerProfileInputSchema.safeParse({ ...input, startDate: null, targetEndDate: null }).success).toBe(true);
    expect(learnerProfileInputSchema.safeParse({ ...input, startDate: null }).success).toBe(true);
  });

  test("uuid でない id・実在しない日付・知らない目的は通さない", () => {
    expect(learnerProfileInputSchema.safeParse({ ...input, id: "abc" }).success).toBe(false);
    expect(learnerProfileInputSchema.safeParse({ ...input, startDate: "2026-02-30" }).success).toBe(false);
    expect(learnerProfileInputSchema.safeParse({ ...input, targetEndDate: "2027/02/07" }).success).toBe(false);
    expect(learnerProfileInputSchema.safeParse({ ...input, purpose: "mentor" }).success).toBe(false);
  });

  test("終了日が開始日以前なら通さない", () => {
    const same = learnerProfileInputSchema.safeParse({ ...input, targetEndDate: "2026-12-09" });
    expect(same.success).toBe(false);
    expect(same.error?.issues[0]?.message).toBe("目標の終了日は、開始日より後の日付にしてください");
    expect(learnerProfileInputSchema.safeParse({ ...input, targetEndDate: "2026-12-01" }).success).toBe(false);
  });
});

describe("updateLearnerProfile", () => {
  test("成功時: 学習者の行だけを更新し、一覧と学習者の画面を更新する", async () => {
    expect(await updateLearnerProfile(input)).toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith("profiles");
    expect(update).toHaveBeenCalledWith({
      purpose: "other",
      start_date: "2026-12-09",
      target_end_date: "2027-02-07",
    });
    expect(eqId).toHaveBeenCalledWith("id", ID);
    expect(eqRole).toHaveBeenCalledWith("role", "learner");
    expect(revalidatePath).toHaveBeenCalledWith("/mentor");
    expect(revalidatePath).toHaveBeenCalledWith(`/mentor/learners/${ID}`);
  });

  test("target_date_changes には書かない（profiles だけ）", async () => {
    await updateLearnerProfile(input);
    expect(from).toHaveBeenCalledTimes(1);
  });

  test("メンターでなければ、管理用のクライアントを作らずに止まる", async () => {
    requireMentor.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(updateLearnerProfile(input)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("メンターの確認は入力の検証より先", async () => {
    requireMentor.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(updateLearnerProfile({ ...input, id: "abc" })).rejects.toThrow("NEXT_REDIRECT");
  });

  test("入力が正しくなければ更新しない", async () => {
    const result = await updateLearnerProfile({ ...input, startDate: "2026-13-01" });
    expect(result).toEqual({ ok: false, message: "開始日は YYYY-MM-DD 形式で入力してください" });
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  test("0行（学習者でない・いない）なら失敗", async () => {
    select.mockResolvedValue({ data: [], error: null });
    const result = await updateLearnerProfile(input);
    expect(result.ok).toBe(false);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("DB のエラーは日本語のメッセージで ok:false", async () => {
    select.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await updateLearnerProfile(input)).toEqual({
      ok: false,
      message: "保存できませんでした。時間をおいてもう一度お試しください",
    });
  });
});
