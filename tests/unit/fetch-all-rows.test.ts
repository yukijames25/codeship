import { describe, expect, it, vi } from "vitest";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

/** 0..n-1 の行を、範囲（両端を含む）で返す偽のページ */
function pages(n: number) {
  const rows = Array.from({ length: n }, (_, i) => ({ i }));
  return vi.fn(async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }));
}

describe("fetchAllRows（1000 行ずつ、最後まで読む）", () => {
  it("1 ページに収まれば 1 回だけ読む", async () => {
    const page = pages(3);
    expect(await fetchAllRows(page, 1000)).toEqual({ data: [{ i: 0 }, { i: 1 }, { i: 2 }], error: null });
    expect(page.mock.calls).toEqual([[0, 999]]);
  });

  it("ページが満杯なら次のページも読み、全部つなげる", async () => {
    const page = pages(2500);
    const r = await fetchAllRows(page, 1000);
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(2500);
    expect(r.data[2499]).toEqual({ i: 2499 });
    expect(page.mock.calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("ちょうどページの大きさの倍なら、空のページで止まる", async () => {
    const page = pages(4);
    const r = await fetchAllRows(page, 2);
    expect(r.data).toHaveLength(4);
    expect(page).toHaveBeenCalledTimes(3);
  });

  it("途中でエラーなら、そこまでの行とエラーを返して止まる", async () => {
    const error = { code: "500", message: "boom" };
    const page = vi
      .fn()
      .mockResolvedValueOnce({ data: [{ i: 0 }, { i: 1 }], error: null })
      .mockResolvedValueOnce({ data: null, error });
    const r = await fetchAllRows(page, 2);
    expect(r).toEqual({ data: [{ i: 0 }, { i: 1 }], error });
    expect(page).toHaveBeenCalledTimes(2);
  });
});
