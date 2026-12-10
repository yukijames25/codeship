/** Supabase の API が 1 回で返す行の数の上限（既定） */
export const PAGE_SIZE = 1000;

type PageError = { code?: string; message: string };

/**
 * 行が多くても途中で切れないように、`pageSize` 行ずつ最後まで読む。
 * `page(from, to)` は `.range(from, to)` をつけたクエリを返す。ページの間で行が重なったり抜けたりしないよう、
 * クエリには必ず決まった並び（例: `.order("created_at").order("id")`）をつけること。
 * エラーが出たら、そこまでに読んだ行とエラーを返す。
 */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PageError | null }>,
  pageSize: number = PAGE_SIZE,
): Promise<{ data: T[]; error: PageError | null }> {
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) return { data: all, error };
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < pageSize) return { data: all, error: null };
  }
}
