import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  CORRECTION_COLUMNS,
  extractCorrections,
  formatCorrectionsMarkdown,
  truncateText,
  type CorrectionSourceRow,
} from "@/lib/grading/corrections-export";
import { createClient } from "@supabase/supabase-js";
import {
  buildCorrectionsQuery,
  isUnderExportsDir,
  parseExportArgs,
} from "../../../scripts/export-corrections";

const base = { condition: "条件", explain: "説明", deduct: 2 };

const row = (over: Partial<CorrectionSourceRow> & { judgments: unknown[] }): CorrectionSourceRow => ({
  id: "0123456789abcdef-0000-0000-0000-000000000000",
  assignment_id: "js-04-if",
  created_at: "2026-12-10T01:00:00.000Z",
  html: "<p>こんにちは</p>",
  css: "",
  js: "console.log(1);",
  reflection: "if で分けました",
  ...over,
});

describe("extractCorrections", () => {
  test("by が mentor で aiVerdict がある判定だけを、訂正と確認に分ける", () => {
    const groups = extractCorrections([
      row({
        judgments: [
          // 訂正: AI は ok、メンターは violated
          { ...base, criterionId: "reflection", status: "violated", by: "mentor", aiVerdict: "ok", mentorNote: "理由が無い", aiNote: "書けている" },
          // 確認: 同じ
          { ...base, criterionId: "why", status: "ok", by: "mentor", aiVerdict: "ok" },
          // メンターが判定したが AI の判定ではない（プログラムの基準）→ 数えない
          { ...base, criterionId: "has-if", status: "ok", by: "mentor" },
          // AI のまま → 数えない
          { ...base, criterionId: "other", status: "ok", by: "ai" },
          // 形が崩れている → 数えない
          { criterionId: "broken" },
        ],
      }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].assignmentId).toBe("js-04-if");
    expect(groups[0].confirmations).toBe(1);
    expect(groups[0].corrections).toEqual([
      {
        submission: "01234567",
        createdAt: "2026-12-10T01:00:00.000Z",
        criterionId: "reflection",
        aiVerdict: "ok",
        mentorVerdict: "violated",
        mentorNote: "理由が無い",
        aiNote: "書けている",
        reflection: "if で分けました",
        html: "<p>こんにちは</p>",
        css: "",
        js: "console.log(1);",
      },
    ]);
  });

  test("課題 id の順・提出の日時の順に並べる。null の欄は空にする。judgments が配列でなければ飛ばす", () => {
    const j = { ...base, criterionId: "reflection", status: "ok", by: "mentor", aiVerdict: "violated" };
    const groups = extractCorrections([
      row({ id: "bbbbbbbb-2", created_at: "2026-12-11T00:00:00Z", judgments: [j] }),
      row({ id: "aaaaaaaa-1", created_at: "2026-12-09T00:00:00Z", judgments: [j], html: null, reflection: null }),
      row({ id: "cccccccc-3", assignment_id: "css-01-color", judgments: [j] }),
      { ...row({ judgments: [] }), judgments: null },
    ]);
    expect(groups.map((g) => g.assignmentId)).toEqual(["css-01-color", "js-04-if"]);
    expect(groups[1].corrections.map((c) => c.submission)).toEqual(["aaaaaaaa", "bbbbbbbb"]);
    expect(groups[1].corrections[0]).toMatchObject({ html: "", reflection: "" });
  });
});

describe("formatCorrectionsMarkdown", () => {
  test("学習者がだれかを出さない（user_id などは受け取らず、提出 id は 8 文字だけ）", () => {
    expect(CORRECTION_COLUMNS).not.toMatch(/user_id|email|name/);
    const md = formatCorrectionsMarkdown(
      extractCorrections([
        row({ judgments: [{ ...base, criterionId: "reflection", status: "violated", by: "mentor", aiVerdict: "ok" }] }),
      ]),
    );
    expect(md).toContain("### 01234567 / reflection");
    expect(md).not.toContain("0123456789abcdef");
  });

  test("訂正の中身と、確認の数を出す", () => {
    const md = formatCorrectionsMarkdown(
      extractCorrections([
        row({
          judgments: [
            { ...base, criterionId: "reflection", status: "violated", by: "mentor", aiVerdict: "ok", mentorNote: "理由が\n無い" },
            { ...base, criterionId: "why", status: "ok", by: "mentor", aiVerdict: "ok" },
          ],
        }),
      ]),
    );
    expect(md).toContain("訂正 1 件、確認 1 件（1 課題）");
    expect(md).toContain("## js-04-if");
    expect(md).toContain("- 確認（AI と同じ）: 1 件");
    expect(md).toContain("- AI: ✓（ok） → メンター: ✗（violated）");
    expect(md).toContain("- メンターのひとこと: 理由が 無い");
    expect(md).toContain("```text\nif で分けました\n```");
    expect(md).toContain("```js\nconsole.log(1);\n```");
    // 空の css は出さない
    expect(md).not.toContain("css:");
  });

  test("記録が無ければそう書く", () => {
    expect(formatCorrectionsMarkdown([])).toContain("まだありません");
  });

  test("中身に ``` があっても囲みが閉じない", () => {
    const md = formatCorrectionsMarkdown(
      extractCorrections([
        row({
          reflection: "```js\nx\n```",
          judgments: [{ ...base, criterionId: "reflection", status: "violated", by: "mentor", aiVerdict: "ok" }],
        }),
      ]),
    );
    expect(md).toContain("````text\n```js\nx\n```\n````");
  });

  test("長い考察・コードは切る", () => {
    const md = formatCorrectionsMarkdown(
      extractCorrections([
        row({
          reflection: "あ".repeat(50),
          js: "x".repeat(30),
          judgments: [{ ...base, criterionId: "reflection", status: "violated", by: "mentor", aiVerdict: "ok" }],
        }),
      ]),
      { reflectionMax: 10, codeMax: 20 },
    );
    expect(md).toContain(`${"あ".repeat(10)}\n…（あと 40 文字）`);
    expect(md).toContain(`${"x".repeat(20)}\n…（あと 10 文字）`);
  });
});

describe("formatCorrectionsMarkdown の提出日", () => {
  test("時刻は出さず、日本時間の日付だけを出す", () => {
    const md = formatCorrectionsMarkdown(
      extractCorrections([
        row({
          created_at: "2026-12-10T16:30:00.000Z",
          judgments: [{ ...base, criterionId: "reflection", status: "violated", by: "mentor", aiVerdict: "ok" }],
        }),
      ]),
    );
    expect(md).toContain("- 提出日: 2026-12-11");
    expect(md).not.toContain("16:30");
    expect(md).not.toContain("T16");
  });
});

describe("truncateText", () => {
  test("短ければそのまま、長ければ切って残りの数を書く（絵文字も 1 文字と数える）", () => {
    expect(truncateText("abc", 3)).toBe("abc");
    expect(truncateText("abcd", 3)).toBe("abc\n…（あと 1 文字）");
    expect(truncateText("😀😀😀", 2)).toBe("😀😀\n…（あと 1 文字）");
  });
});

describe("parseExportArgs", () => {
  test("--out だけ受け付ける", () => {
    expect(parseExportArgs([])).toEqual({});
    expect(parseExportArgs(["--out", "exports/a.md"])).toEqual({ out: "exports/a.md" });
    expect(parseExportArgs(["--out"])).toHaveProperty("error");
    expect(parseExportArgs(["--out", "--x"])).toHaveProperty("error");
    expect(parseExportArgs(["--limit", "3"])).toHaveProperty("error");
  });
});

describe("buildCorrectionsQuery", () => {
  test("judgments の絞りこみは jsonb の形（cs.[{\"by\":\"mentor\"}]）になる", () => {
    // 送らずに URL だけ見る。鍵はダミー
    const supabase = createClient("http://127.0.0.1:54321", "dummy-key");
    const url = (buildCorrectionsQuery(supabase, 0, 999) as unknown as { url: URL }).url;
    expect(url.pathname).toBe("/rest/v1/submissions");
    expect(url.searchParams.get("judgments")).toBe('cs.[{"by":"mentor"}]');
    expect(url.searchParams.get("order")).toBe("created_at.asc,id.asc");
    expect(url.searchParams.get("offset")).toBe("0");
    expect(url.searchParams.get("limit")).toBe("1000");
  });
});

describe("isUnderExportsDir", () => {
  test("exports/ の中だけ true", () => {
    const cwd = "/repo";
    expect(isUnderExportsDir("exports/a.md", cwd)).toBe(true);
    expect(isUnderExportsDir("exports/sub/a.md", cwd)).toBe(true);
    expect(isUnderExportsDir("/repo/exports/a.md", cwd)).toBe(true);
    expect(isUnderExportsDir("exports", cwd)).toBe(false);
    expect(isUnderExportsDir("a.md", cwd)).toBe(false);
    expect(isUnderExportsDir("docs/a.md", cwd)).toBe(false);
    expect(isUnderExportsDir("exports/../a.md", cwd)).toBe(false);
    expect(isUnderExportsDir("exports-old/a.md", cwd)).toBe(false);
    expect(isUnderExportsDir("/tmp/a.md", cwd)).toBe(false);
  });
});
