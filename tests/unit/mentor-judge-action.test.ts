import { beforeEach, describe, expect, test, vi } from "vitest";

const maybeSingle = vi.fn();
const updateSelect = vi.fn();
const updateEq = vi.fn(() => ({ select: updateSelect }));
const update = vi.fn(() => ({ eq: updateEq }));
const selectEq = vi.fn(() => ({ maybeSingle }));
const select = vi.fn(() => ({ eq: selectEq }));
const from = vi.fn(() => ({ select, update }));
const createSupabaseAdminClient = vi.fn(() => ({ from }));
const requireMentor = vi.fn(async () => ({ userId: "mentor-1", profile: { role: "mentor" } }));
const revalidatePath = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient }));
vi.mock("@/lib/auth", () => ({ requireMentor }));
vi.mock("next/cache", () => ({ revalidatePath }));

const { judgeCriterion } = await import("@/app/mentor/learners/[id]/actions");

const ID = "123e4567-e89b-42d3-a456-426614174000";
const LEARNER = "223e4567-e89b-42d3-a456-426614174000";
const ok = { criterionId: "a", condition: "c", explain: "e", deduct: 4, status: "ok" };
const pending = { criterionId: "r", condition: "c", explain: "e", deduct: 3, status: "pending" };

beforeEach(() => {
  vi.clearAllMocks();
  maybeSingle.mockResolvedValue({ data: { user_id: LEARNER, max_score: 10, judgments: [ok, pending] }, error: null });
  updateSelect.mockResolvedValue({ data: [{ id: ID }], error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("judgeCriterion", () => {
  test("成功: 判定・点数・状態を更新し、メンターの画面を再検証", async () => {
    expect(await judgeCriterion(ID, "r", "violated", " もう一歩です ")).toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith("submissions");
    expect(selectEq).toHaveBeenCalledWith("id", ID);
    expect(update).toHaveBeenCalledWith({
      judgments: [ok, { ...pending, status: "violated", by: "mentor", mentorNote: "もう一歩です", mentorJudgedAt: expect.any(String) }],
      score: 7,
      status: "graded",
    });
    // 書きかえるのは、押した提出の1行だけ
    expect(update).toHaveBeenCalledTimes(1);
    expect(updateEq).toHaveBeenCalledTimes(1);
    expect(updateEq).toHaveBeenCalledWith("id", ID);
    expect(revalidatePath).toHaveBeenCalledWith(`/mentor/learners/${LEARNER}`);
    expect(revalidatePath).toHaveBeenCalledWith("/mentor");
  });
  test("メンターでなければ何もしない（requireMentor が投げる）", async () => {
    requireMentor.mockRejectedValueOnce(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(judgeCriterion(ID, "r", "ok", "")).rejects.toThrow();
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });
  test("検証エラーでは DB に触らない", async () => {
    expect((await judgeCriterion("not-a-uuid", "r", "ok", "")).ok).toBe(false);
    expect((await judgeCriterion(ID, "r", "pending" as "ok", "")).ok).toBe(false);
    expect(await judgeCriterion(ID, "r", "ok", "あ".repeat(501))).toEqual({
      ok: false,
      message: "ひとことは500文字までにしてください",
    });
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });
  test("メンターの判定も、もう一度書きかえられる（aiVerdict は AI のまま、点も計算し直す）", async () => {
    const mentorJudged = { ...pending, status: "ok", by: "mentor", mentorNote: "前", aiNote: "AI の理由", aiVerdict: "violated" };
    maybeSingle.mockResolvedValueOnce({ data: { user_id: LEARNER, max_score: 10, judgments: [ok, mentorJudged] }, error: null });
    expect(await judgeCriterion(ID, "r", "violated", "")).toEqual({ ok: true });
    expect(update).toHaveBeenCalledWith({
      judgments: [ok, { ...pending, status: "violated", by: "mentor", note: "AI の理由", aiVerdict: "violated", mentorJudgedAt: expect.any(String) }],
      score: 7,
      status: "graded",
    });
  });
  test("提出や基準が無ければ更新しない", async () => {
    maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect(await judgeCriterion(ID, "r", "ok", "")).toEqual({
      ok: false,
      message: "この提出か基準が見つかりませんでした。ページを読みこみ直してください",
    });
    expect((await judgeCriterion(ID, "zzz", "ok", "")).ok).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  test("DB エラーは throw せず ok:false", async () => {
    updateSelect.mockResolvedValueOnce({ data: null, error: { code: "x", message: "boom" } });
    expect((await judgeCriterion(ID, "r", "ok", "")).ok).toBe(false);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
