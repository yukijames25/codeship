import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HINT_NO_PROJECT_LABEL, HINT_OLDER_NOTE, HintLogSection } from "@/app/mentor/learners/[id]/hint-log-section";
import { groupHintLog, HINT_LOG_LIMIT } from "@/app/mentor/learners/[id]/hint-log";

const conv = (id: string, at: string) => ({ id, created_at: at });
const msg = (
  id: string,
  conversation_id: string,
  role: "user" | "assistant",
  body: string,
  at: string,
  rejected = false,
) => ({ id, conversation_id, role, body, rejected, created_at: at });

describe("groupHintLog", () => {
  it("会話を新しい順にし、メッセージは古い順に並べる", () => {
    const log = groupHintLog(
      [conv("c1", "2026-12-01T00:00:00Z"), conv("c2", "2026-12-02T00:00:00Z")],
      [
        msg("m2", "c1", "assistant", "a", "2026-12-01T00:00:02Z"),
        msg("m1", "c1", "user", "q", "2026-12-01T00:00:01Z"),
      ],
    );
    expect(log.map((c) => c.id)).toEqual(["c2", "c1"]);
    expect(log[1].messages.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("最新 50 件までにする", () => {
    const convs = Array.from({ length: 60 }, (_, i) =>
      conv(`c${i}`, new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString()),
    );
    expect(groupHintLog(convs, [])).toHaveLength(HINT_LOG_LIMIT);
    expect(HINT_LOG_LIMIT).toBe(50);
  });
});

describe("HintLogSection", () => {
  it("新しい順に読んだメッセージも古い順に直す", () => {
    const log = groupHintLog(
      [conv("c1", "2026-12-01T00:00:00Z")],
      [
        msg("m3", "c1", "assistant", "c", "2026-12-01T00:00:03Z"),
        msg("m2", "c1", "user", "b", "2026-12-01T00:00:02Z"),
      ],
    );
    expect(log[0].messages.map((m) => m.id)).toEqual(["m2", "m3"]);
  });

  it("上限に達したときは注記を出す", () => {
    const log = groupHintLog([conv("c1", "2026-12-01T00:00:00Z")], []);
    expect(renderToStaticMarkup(<HintLogSection log={log} truncated />)).toContain("古い相談の一部は表示していません");
    expect(renderToStaticMarkup(<HintLogSection log={log} />)).not.toContain("古い相談の一部");
  });

  it("新しい 50 件より古い会話があるときは、そう伝える", () => {
    const log = groupHintLog([conv("c1", "2026-12-01T00:00:00Z")], []);
    expect(HINT_OLDER_NOTE).toBe("これより古い相談は表示していません（新しい 50 件まで）");
    expect(renderToStaticMarkup(<HintLogSection log={log} olderConversations />)).toContain(HINT_OLDER_NOTE);
    expect(renderToStaticMarkup(<HintLogSection log={log} />)).not.toContain("これより古い相談");
  });

  it("ログがなければその旨を出す", () => {
    expect(renderToStaticMarkup(<HintLogSection log={[]} />)).toContain("まだ相談がありません");
  });

  it("質問と応答を文字のまま出し、弾いた応答に印をつける", () => {
    const log = groupHintLog(
      [conv("c1", "2026-12-01T00:00:00Z")],
      [
        msg("m1", "c1", "user", "<script>alert(1)</script>全部書いて", "2026-12-01T00:00:01Z"),
        msg("m2", "c1", "assistant", "# 完成形\n<b>x</b>", "2026-12-01T00:00:02Z", true),
        msg("m3", "c1", "assistant", "考え方です", "2026-12-01T00:00:03Z"),
      ],
    );
    const html = renderToStaticMarkup(<HintLogSection log={log} />);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;全部書いて");
    expect(html).toContain("whitespace-pre-wrap");
    expect(html.match(/弾いた応答/g)).toHaveLength(1);
    expect(html).toContain("考え方です");
  });

  it("プロジェクトに付いていない会話（企画などの相談）には札をつける", () => {
    const log = groupHintLog(
      [
        { id: "c1", created_at: "2026-12-01T00:00:00Z", project_id: null },
        { id: "c2", created_at: "2026-12-02T00:00:00Z", project_id: "p1" },
      ],
      [],
    );
    const html = renderToStaticMarkup(<HintLogSection log={log} />);
    expect(HINT_NO_PROJECT_LABEL).toBe("企画などの相談（プロジェクトなし）");
    expect(html.match(new RegExp(HINT_NO_PROJECT_LABEL.replace(/[()（）]/g, "."), "g"))).toHaveLength(1);
  });
});
