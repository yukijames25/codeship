import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { TARGET_DATE_MESSAGES as M, extendErrorMessage, extendMinDate, isValidYmd } from "@/lib/target-date";

const rpc = vi.fn();
const createSupabaseServerClient = vi.fn(async () => ({ rpc }));
const getUserIdOrNull = vi.fn<() => Promise<string | null>>(async () => "user-1");
const revalidatePath = vi.fn();

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("@/lib/auth", () => ({ getUserIdOrNull }));
vi.mock("next/cache", () => ({ revalidatePath }));

const { extendTargetDate } = await import("@/app/target-date/actions");
const { TargetDateView } = await import("@/app/target-date/target-date-section");

const ENGLISH = /[A-Za-z]{3,}/;

describe("extendErrorMessage", () => {
  test.each([
    [{ code: "22023", message: "new_date is required" }, M.dateRequired],
    [{ code: "22023", message: "profile not found" }, M.profileNotFound],
    [{ code: "22023", message: "new_date must not be in the past" }, M.past],
    [{ code: "22023", message: "new_date must be after the current target_end_date" }, M.notAfter],
    [{ code: "42501", message: "not authenticated" }, M.sessionExpired],
    [{ code: "23514", message: 'new row violates check constraint "target_date_changes_reason_check"' }, M.reasonTooLong],
    [{ code: "22007", message: "invalid input syntax for type date" }, M.dateInvalid],
    [{ code: "XX000", message: "something else" }, M.failed],
    [{}, M.failed],
  ])("%o → 日本語", (error, expected) => {
    const msg = extendErrorMessage(error);
    expect(msg).toBe(expected);
    expect(msg).not.toMatch(ENGLISH);
  });
});

describe("isValidYmd / extendMinDate", () => {
  test("実在する日付だけ", () => {
    expect(isValidYmd("2026-12-31")).toBe(true);
    expect(isValidYmd("2027-02-29")).toBe(false);
    expect(isValidYmd("2026/12/31")).toBe(false);
    expect(isValidYmd("")).toBe(false);
  });
  test("今日と、今の終了日の翌日の遅いほう", () => {
    expect(extendMinDate(null, "2026-12-09")).toBe("2026-12-09");
    expect(extendMinDate("2026-12-31", "2026-12-09")).toBe("2027-01-01");
    expect(extendMinDate("2026-12-01", "2026-12-09")).toBe("2026-12-09");
    expect(extendMinDate("2026-12-08", "2026-12-09")).toBe("2026-12-09");
  });
});

describe("extendTargetDate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T03:00:00Z")); // 日本時間 12/9 12:00
    getUserIdOrNull.mockResolvedValue("user-1");
    rpc.mockResolvedValue({ data: null, error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
    return () => vi.useRealTimers();
  });

  test("成功: RPC を呼び、/ を再検証して新しい終了日を返す", async () => {
    expect(await extendTargetDate({ newDate: "2027-01-31", reason: "  就活で忙しい  " })).toEqual({
      ok: true,
      targetEndDate: "2027-01-31",
    });
    expect(rpc).toHaveBeenCalledWith("extend_target_date", { new_date: "2027-01-31", reason: "就活で忙しい" });
    expect(revalidatePath).toHaveBeenCalledWith("/");
  });

  test("今日（日本時間）は送れる", async () => {
    expect((await extendTargetDate({ newDate: "2026-12-09", reason: "r" })).ok).toBe(true);
  });

  test.each([
    [{ newDate: "", reason: "r" }, M.dateRequired],
    [{ newDate: "2027-02-30", reason: "r" }, M.dateInvalid],
    [{ newDate: "2026-12-08", reason: "r" }, M.past],
    [{ newDate: "2027-01-31", reason: "   " }, M.reasonRequired],
    [{ newDate: "2027-01-31", reason: "あ".repeat(201) }, M.reasonTooLong],
  ])("入力の誤り %o は RPC を呼ばずに日本語", async (input, message) => {
    expect(await extendTargetDate(input)).toEqual({ ok: false, message });
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("理由はちょうど200字まで通る（絵文字はコードポイントで数える）", async () => {
    expect((await extendTargetDate({ newDate: "2027-01-31", reason: "😀".repeat(200) })).ok).toBe(true);
  });

  test("同じ日付: RPC の英語のエラーを日本語にする", async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "22023", message: "new_date must be after the current target_end_date" },
    });
    expect(await extendTargetDate({ newDate: "2026-12-31", reason: "r" })).toEqual({ ok: false, message: M.notAfter });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("未ログイン", async () => {
    getUserIdOrNull.mockResolvedValueOnce(null);
    expect(await extendTargetDate({ newDate: "2027-01-31", reason: "r" })).toEqual({
      ok: false,
      message: M.sessionExpired,
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  test("例外でも ok:false", async () => {
    rpc.mockRejectedValueOnce(new Error("network"));
    expect(await extendTargetDate({ newDate: "2027-01-31", reason: "r" })).toEqual({ ok: false, message: M.failed });
    createSupabaseServerClient.mockRejectedValueOnce(new Error("env"));
    expect(await extendTargetDate({ newDate: "2027-01-31", reason: "r" })).toEqual({ ok: false, message: M.failed });
  });
});

describe("TargetDateView", () => {
  test("今の終了日・フォーム・履歴（日本時間）", () => {
    const html = renderToStaticMarkup(
      <TargetDateView
        targetEndDate="2027-01-31"
        today="2026-12-09"
        history={[
          {
            id: "a",
            old_date: "2026-12-31",
            new_date: "2027-01-31",
            reason: "就活",
            created_at: "2026-12-09T15:30:00Z",
          },
          { id: "b", old_date: null, new_date: "2026-12-31", reason: "", created_at: "2026-12-01T00:00:00Z" },
        ]}
      />,
    );
    expect(html).toContain("今の終了日: 2027/01/31");
    expect(html).toContain('min="2027-02-01"');
    expect(html).toContain("終了日を延ばす");
    expect(html).toContain("2026/12/31 → 2027/01/31");
    // UTC 12/9 15:30 は日本時間 12/10 0:30
    expect(html).toContain("2026/12/10 00:30 に変更");
    expect(html).toContain("理由: 就活");
    expect(html).toContain("未設定 → 2026/12/31");
  });
  test("履歴が無ければ記録の欄は出さない", () => {
    const html = renderToStaticMarkup(<TargetDateView targetEndDate={null} today="2026-12-09" history={[]} />);
    expect(html).toContain("終了日はまだ決まっていません");
    expect(html).not.toContain("延ばした記録");
  });
});
