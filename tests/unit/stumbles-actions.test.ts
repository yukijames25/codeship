import { beforeEach, describe, expect, test, vi } from "vitest";

const insert = vi.fn();
const select = vi.fn();
const eq2 = vi.fn(() => ({ select }));
const eq1 = vi.fn(() => ({ eq: eq2 }));
const update = vi.fn(() => ({ eq: eq1 }));
const from = vi.fn(() => ({ insert, update }));
const createSupabaseServerClient = vi.fn(async () => ({ from }));
const getUserIdOrNull = vi.fn<() => Promise<string | null>>(async () => "user-1");
const revalidatePath = vi.fn();

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("@/lib/auth", () => ({ getUserIdOrNull }));
vi.mock("next/cache", () => ({ revalidatePath }));

const { createStumble, updateStumble } = await import("@/app/stumbles/actions");

const input = {
  occurredOn: "2026-12-03",
  title: "flex が効かない",
  whatHappened: "並ばない",
  whatTried: "調べた",
  externalAi: "ChatGPT に聞いた",
  resolution: "",
  resolved: false,
};
const row = {
  occurred_on: "2026-12-03",
  title: "flex が効かない",
  what_happened: "並ばない",
  what_tried: "調べた",
  external_ai: "ChatGPT に聞いた",
  resolution: "",
  resolved: false,
};
const ID = "123e4567-e89b-42d3-a456-426614174000";

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdOrNull.mockResolvedValue("user-1");
  insert.mockResolvedValue({ error: null });
  select.mockResolvedValue({ data: [{ id: ID }], error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("createStumble", () => {
  test("成功: セッションの user_id を付けて insert し、/stumbles を再検証", async () => {
    expect(await createStumble(input)).toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith("stumbles");
    expect(insert).toHaveBeenCalledWith({ user_id: "user-1", ...row });
    expect(revalidatePath).toHaveBeenCalledWith("/stumbles");
  });
  test("入力の user_id は無視される", async () => {
    await createStumble({ ...input, user_id: "other" } as typeof input);
    expect(insert.mock.calls[0][0].user_id).toBe("user-1");
  });
  test("未ログイン", async () => {
    getUserIdOrNull.mockResolvedValueOnce(null);
    expect(await createStumble(input)).toEqual({ ok: false, message: "ログインが切れました。もう一度ログインしてください" });
    expect(insert).not.toHaveBeenCalled();
  });
  test("検証エラーは最初の日本語メッセージ", async () => {
    expect(await createStumble({ ...input, title: "" })).toEqual({ ok: false, message: "題名を入力してください" });
    expect(await createStumble({ ...input, occurredOn: "2026-02-30" })).toEqual({
      ok: false,
      message: "日付の形式が正しくありません",
    });
    expect(insert).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  test("DB エラーは throw せず ok:false", async () => {
    insert.mockResolvedValueOnce({ error: { code: "x", message: "boom" } });
    const r = await createStumble(input);
    expect(r.ok).toBe(false);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  test("client が throw しても ok:false", async () => {
    createSupabaseServerClient.mockRejectedValueOnce(new Error("env"));
    expect((await createStumble(input)).ok).toBe(false);
  });
});

describe("updateStumble", () => {
  test("成功: id と user_id で絞って update", async () => {
    expect(await updateStumble(ID, input)).toEqual({ ok: true });
    expect(update).toHaveBeenCalledWith(row);
    expect(eq1).toHaveBeenCalledWith("id", ID);
    expect(eq2).toHaveBeenCalledWith("user_id", "user-1");
    expect(select).toHaveBeenCalledWith("id");
    expect(revalidatePath).toHaveBeenCalledWith("/stumbles");
  });
  test("0行なら記録が見つかりません", async () => {
    select.mockResolvedValueOnce({ data: [], error: null });
    expect(await updateStumble(ID, input)).toEqual({ ok: false, message: "記録が見つかりません" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  test("UUID でない id は DB に触れず拒否", async () => {
    expect(await updateStumble("not-a-uuid", input)).toEqual({ ok: false, message: "記録が見つかりません" });
    expect(await updateStumble(123 as unknown as string, input)).toEqual({ ok: false, message: "記録が見つかりません" });
    expect(update).not.toHaveBeenCalled();
  });
  test("未ログイン / 検証エラー / DB エラー", async () => {
    getUserIdOrNull.mockResolvedValueOnce(null);
    expect(await updateStumble(ID, input)).toEqual({ ok: false, message: "ログインが切れました。もう一度ログインしてください" });
    expect(await updateStumble(ID, { ...input, title: "あ".repeat(101) })).toEqual({
      ok: false,
      message: "題名は100文字までです",
    });
    select.mockResolvedValueOnce({ data: null, error: { code: "x", message: "boom" } });
    expect((await updateStumble(ID, input)).ok).toBe(false);
  });
});
