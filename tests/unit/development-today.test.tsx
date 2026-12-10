import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { developmentDay, parseTaskTable, todayRow } from "@/lib/development-today";

const createSupabaseServerClient = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));

const { DevelopmentTodayView, loadTodayInputs, todayComesFirst, todayViewProps } = await import(
  "@/app/development-today"
);

const TABLE = `# タスク分解

| 日 | やること | できたと分かること |
|---|---|---|
| 1 | 画面の枠を作る | index.html が開ける |
| 2 | 一覧を出す | 3件並ぶ |
| 3 | 保存する | 再読み込みしても残る |
`;

describe("parseTaskTable", () => {
  test("基本の表", () => {
    expect(parseTaskTable(TABLE)).toEqual([
      { day: 1, todo: "画面の枠を作る", done: "index.html が開ける" },
      { day: 2, todo: "一覧を出す", done: "3件並ぶ" },
      { day: 3, todo: "保存する", done: "再読み込みしても残る" },
    ]);
  });

  test("全角の｜・前後の空白・「1日目」「Day 1」・揃えの行・CRLF", () => {
    const md = [
      "前置き",
      "  ｜ 日 ｜ やること ｜ できたと分かること ｜  ",
      "| :--- | :---: | ---: |",
      "|  1日目  |   枠  |  開ける |",
      "｜Day 2｜一覧｜並ぶ｜",
      "| day3 | 保存 | 残る |",
      "| １日 | 全角数字 | 読める |",
    ].join("\r\n");
    expect(parseTaskTable(md)).toEqual([
      { day: 1, todo: "枠", done: "開ける" },
      { day: 2, todo: "一覧", done: "並ぶ" },
      { day: 3, todo: "保存", done: "残る" },
      { day: 1, todo: "全角数字", done: "読める" },
    ]);
  });

  test("両端の | が無い表・セルの中の \\|", () => {
    const md = "日 | やること | できたと分かること\n---|---|---\n1 | a \\| b | c";
    expect(parseTaskTable(md)).toEqual([{ day: 1, todo: "a | b", done: "c" }]);
  });

  test("表は空行で終わり、日が読めない行は飛ばす", () => {
    const md = `| 日 | やること | できたと分かること |
|---|---|---|
| 1 | a | b |
| 予備 | c | d |
| 0 | e | f |
| 2 | g |

| 3 | 別の表 | x |`;
    expect(parseTaskTable(md)).toEqual([
      { day: 1, todo: "a", done: "b" },
      { day: 2, todo: "g", done: "" },
    ]);
  });

  test("見出しが無い・違うときは null", () => {
    expect(parseTaskTable("")).toBeNull();
    expect(parseTaskTable("| 1 | a | b |")).toBeNull();
    expect(parseTaskTable("| 日 | やる | 完了 |\n|---|---|---|\n| 1 | a | b |")).toBeNull();
    expect(parseTaskTable("ただの文章です")).toBeNull();
  });

  test("見出しだけなら空の配列", () => {
    expect(parseTaskTable("| 日 | やること | できたと分かること |\n|---|---|---|")).toEqual([]);
  });
});

describe("developmentDay", () => {
  // 日本時間 2026/12/10 0:00 は UTC 2026-12-09T15:00:00Z
  const started = "2026-12-09T14:59:59Z"; // 日本時間 12/9 23:59:59

  test("タスク分解を最初に保存した日（日本時間）が1日目", () => {
    expect(developmentDay(started, new Date("2026-12-09T14:59:59Z"))).toBe(1);
  });
  test("日本時間の 0:00 で2日目になる", () => {
    expect(developmentDay(started, new Date("2026-12-09T15:00:00Z"))).toBe(2);
    expect(developmentDay("2026-12-09T15:00:00Z", new Date("2026-12-09T15:00:00Z"))).toBe(1);
    expect(developmentDay("2026-12-09T15:00:00Z", new Date("2026-12-09T14:59:59Z"))).toBe(0);
  });
  test("何日もあと", () => {
    expect(developmentDay(started, new Date("2026-12-19T03:00:00Z"))).toBe(11);
  });
  test("読めない日時は NaN", () => {
    expect(developmentDay("not a date", new Date())).toBeNaN();
  });
});

describe("todayRow", () => {
  const rows = parseTaskTable(TABLE)!;
  test("その日の行", () => {
    expect(todayRow(rows, 2)?.todo).toBe("一覧を出す");
  });
  test("表の外の日・NaN は null", () => {
    expect(todayRow(rows, 0)).toBeNull();
    expect(todayRow(rows, 4)).toBeNull();
    expect(todayRow(rows, NaN)).toBeNull();
  });
});

describe("todayViewProps", () => {
  // タスク分解を最初に保存した日時。日本時間 12/8 → 12/9 は2日目
  const started = "2026-12-08T01:00:00Z";
  const now = new Date("2026-12-09T03:00:00Z");

  test("今日の行がある", () => {
    expect(todayViewProps(started, TABLE, now)).toEqual({
      kind: "row",
      day: 2,
      row: { day: 2, todo: "一覧を出す", done: "3件並ぶ" },
    });
  });
  test("タスク分解が無い", () => {
    expect(todayViewProps(null, null, now)).toEqual({ kind: "fallback", reason: "noTasks", day: null, lastDay: null });
  });
  test("表が読めない", () => {
    expect(todayViewProps(started, "表がありません", now)).toMatchObject({ kind: "fallback", reason: "unreadable" });
  });
  test("表の最後の日を過ぎた", () => {
    expect(todayViewProps(started, TABLE, new Date("2026-12-20T03:00:00Z"))).toEqual({
      kind: "fallback",
      reason: "outOfRange",
      day: 13,
      lastDay: 3,
    });
  });
  test("1日目より前・最初に保存した日時が無い", () => {
    expect(todayViewProps("2026-12-10T01:00:00Z", TABLE, now)).toMatchObject({ kind: "fallback", day: null });
    expect(todayViewProps(null, TABLE, now)).toMatchObject({ kind: "fallback", reason: "outOfRange", day: null });
  });
});

describe("DevelopmentTodayView", () => {
  test("今日（N日目）・やること・できたと分かること", () => {
    const html = renderToStaticMarkup(
      <DevelopmentTodayView kind="row" day={2} row={{ day: 2, todo: "一覧を出す", done: "3件並ぶ" }} />,
    );
    expect(html).toContain("今日（2日目）");
    expect(html).toContain("やること");
    expect(html).toContain("一覧を出す");
    expect(html).toContain("できたと分かること");
    expect(html).toContain("3件並ぶ");
    expect(html).toContain("予定とずれたら、タスク分解の表を直して保存しましょう");
  });
  test("読めないときは「タスク分解を開く」", () => {
    const html = renderToStaticMarkup(
      <DevelopmentTodayView kind="fallback" reason="outOfRange" day={13} lastDay={3} />,
    );
    expect(html).toMatch(/href="\/development\/tasks"[^>]*>タスク分解を開く</);
    expect(html).toContain("表は3日目まで");
    expect(html).toContain("タスク分解を書いてから13日目です");
    expect(html).not.toContain("開発期の13日目");
    expect(html).toContain("予定とずれたら、タスク分解の表を直して保存しましょう");
  });
  test("表が読めないときは、ずれの案内は出さない", () => {
    const html = renderToStaticMarkup(
      <DevelopmentTodayView kind="fallback" reason="unreadable" day={2} lastDay={null} />,
    );
    expect(html).not.toContain("予定とずれたら");
  });
  test("表が読めないときは、どう直せばよいかを言う", () => {
    const html = renderToStaticMarkup(
      <DevelopmentTodayView kind="fallback" reason="unreadable" day={2} lastDay={null} />,
    );
    expect(html).toContain(
      "タスク分解の表が読めませんでした。表の1行目を「| 日 | やること | できたと分かること |」に戻してください",
    );
  });
  test("タスク分解がまだ無いときは、閉じているページへのリンクを出さない", () => {
    const html = renderToStaticMarkup(
      <DevelopmentTodayView kind="fallback" reason="noTasks" day={null} lastDay={null} />,
    );
    expect(html).toContain("タスク分解を書くと、ここに今日やることが出ます");
    expect(html).not.toContain("href=");
  });
});

describe("loadTodayInputs", () => {
  /** phase_artifacts だけを返す、最小の偽クライアント。並び順で「最初」と「最新」を分ける。 */
  function fakeClient(rows: { created_at: string; body: string }[]) {
    const tables: string[] = [];
    const filters: [string, unknown][] = [];
    const client = {
      from(table: string) {
        tables.push(table);
        let ascending = false;
        const q = {
          select: () => q,
          eq: (col: string, v: unknown) => (filters.push([col, v]), q),
          order: (_col: string, o: { ascending: boolean }) => ((ascending = o.ascending), q),
          limit: () => q,
          maybeSingle: async () => {
            const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at));
            return { data: (ascending ? sorted[0] : sorted[sorted.length - 1]) ?? null, error: null };
          },
        };
        return q;
      },
    };
    return { client, tables, filters };
  }

  test("起点は最初に保存したタスク分解の日時、本文は最新のもの", async () => {
    const f = fakeClient([
      { created_at: "2026-12-10T01:00:00Z", body: "直した表" },
      { created_at: "2026-12-08T01:00:00Z", body: "最初の表" },
    ]);
    createSupabaseServerClient.mockResolvedValueOnce(f.client);
    expect(await loadTodayInputs("u1")).toEqual({ tasksStartedAt: "2026-12-08T01:00:00Z", tasksBody: "直した表" });
    // 開発期に入った日（profiles）は読まない
    expect(f.tables).toEqual(["phase_artifacts", "phase_artifacts"]);
    expect(f.filters).toContainEqual(["phase", "tasks"]);
    expect(f.filters).toContainEqual(["user_id", "u1"]);
  });
  test("タスク分解が無い・読めない", async () => {
    createSupabaseServerClient.mockResolvedValueOnce(fakeClient([]).client);
    expect(await loadTodayInputs("u1")).toEqual({ tasksStartedAt: null, tasksBody: null });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    createSupabaseServerClient.mockRejectedValueOnce(new Error("down"));
    expect(await loadTodayInputs("u1")).toEqual({ tasksStartedAt: null, tasksBody: null });
    error.mockRestore();
  });
});

describe("todayComesFirst", () => {
  test("タスク分解があれば「開発期」の欄より上、まだ無ければ下に出す", () => {
    expect(todayComesFirst({ kind: "row", day: 2, row: { day: 2, todo: "a", done: "b" } })).toBe(true);
    expect(todayComesFirst({ kind: "fallback", reason: "outOfRange", day: 9, lastDay: 3 })).toBe(true);
    expect(todayComesFirst({ kind: "fallback", reason: "unreadable", day: 1, lastDay: null })).toBe(true);
    expect(todayComesFirst({ kind: "fallback", reason: "noTasks", day: 1, lastDay: null })).toBe(false);
  });
});
