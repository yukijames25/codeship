import { describe, expect, it } from "vitest";
import type { Assignment } from "@/lib/content/schema";
import type { Judgment } from "@/lib/grading/grade";
import {
  aiUsageLabel,
  countAiReflection,
  daysSinceInTokyo,
  developmentStageLabel,
  draftToShow,
  isUuid,
  learnerAccount,
  showJudgeForm,
  summarizeLearner,
  todayAiUsage,
} from "@/lib/mentor";
import type { SubmissionSummaryRow } from "@/lib/progress";

const assignments = [
  { id: "a1", day: 1, order: 1, points: 10 },
  { id: "a2", day: 1, order: 2, points: 10 },
  { id: "a3", day: 2, order: 1, points: 10 },
] as unknown as Assignment[];

function row(assignment_id: string, created_at: string, status: "graded" | "partial", score = 5): SubmissionSummaryRow {
  return { assignment_id, score, max_score: 10, status, created_at };
}

describe("summarizeLearner", () => {
  it("提出0なら submitted 0・lastSubmittedAt null", () => {
    expect(summarizeLearner(assignments, [], 0)).toEqual({
      submitted: 0,
      total: 3,
      lastSubmittedAt: null,
      lastActivityAt: null,
      lastArtifactAt: null,
      pendingCount: 0,
      stumbleCount: 0,
      phase: "basics",
      nextDevelopmentPhase: null,
      retroReviewed: false,
    });
  });

  it("同じ課題に2回出しても submitted は1、lastSubmittedAt は新しい方", () => {
    const r = summarizeLearner(
      assignments,
      [row("a1", "2026-12-01T00:00:00Z", "graded"), row("a1", "2026-12-03T00:00:00Z", "graded")],
      2,
    );
    expect(r.submitted).toBe(1);
    expect(r.lastSubmittedAt).toBe("2026-12-03T00:00:00Z");
    expect(r.stumbleCount).toBe(2);
  });

  it("最新が partial の課題だけ pendingCount に数える", () => {
    const r = summarizeLearner(
      assignments,
      [
        row("a1", "2026-12-01T00:00:00Z", "partial"),
        row("a1", "2026-12-02T00:00:00Z", "graded"),
        row("a2", "2026-12-01T00:00:00Z", "graded"),
        row("a2", "2026-12-02T00:00:00Z", "partial"),
      ],
      0,
    );
    expect(r.pendingCount).toBe(1);
    expect(r.submitted).toBe(2);
  });

  it("課題に無い assignment_id は数えない", () => {
    const r = summarizeLearner(assignments, [row("zzz", "2026-12-01T00:00:00Z", "partial")], 0);
    expect(r.submitted).toBe(0);
    expect(r.pendingCount).toBe(0);
  });
});

describe("summarizeLearner 開発期", () => {
  it("開発期の学習者の次のフェーズを要約に入れる", () => {
    const artifacts = [{ id: "x1", phase: "plan" as const, body: "b", created_at: "2026-12-02T00:00:00Z" }];
    const reviews = [
      {
        id: "r1",
        artifact_id: "x1",
        phase: "plan" as const,
        status: "unavailable" as const,
        result: null,
        model: "m",
        created_at: "2026-12-02T00:01:00Z",
      },
    ];
    const r = summarizeLearner(assignments, [], 0, { phase: "development", artifacts, reviews });
    expect(r.phase).toBe("development");
    expect(r.nextDevelopmentPhase).toBe("requirements");
  });

  it("開発期でまだ何も無ければ次は plan、基礎期なら null", () => {
    expect(
      summarizeLearner(assignments, [], 0, { phase: "development", artifacts: [], reviews: [] })
        .nextDevelopmentPhase,
    ).toBe("plan");
    expect(summarizeLearner(assignments, [], 0).nextDevelopmentPhase).toBeNull();
  });
});

describe("summarizeLearner 最後の活動", () => {
  const artifact = (created_at: string) => ({
    id: `x-${created_at}`,
    phase: "plan" as const,
    body: "b",
    created_at,
  });
  const review = (created_at: string) => ({
    id: `r-${created_at}`,
    artifact_id: "x",
    phase: "plan" as const,
    status: "ok" as const,
    result: null,
    model: "m",
    created_at,
  });

  it("提出だけなら、最後の活動は最後の提出", () => {
    const r = summarizeLearner(assignments, [row("a1", "2026-12-03T00:00:00Z", "graded")], 0);
    expect(r.lastActivityAt).toBe("2026-12-03T00:00:00Z");
  });

  it("プロジェクトの保存が提出より新しければ、そちらを最後の活動にする", () => {
    const r = summarizeLearner(assignments, [row("a1", "2026-12-03T00:00:00Z", "graded")], 0, {
      phase: "development",
      artifacts: [],
      reviews: [],
      projectUpdatedAt: "2026-12-08T10:00:00Z",
    });
    expect(r.lastSubmittedAt).toBe("2026-12-03T00:00:00Z");
    expect(r.lastActivityAt).toBe("2026-12-08T10:00:00Z");
  });

  it("成果物とレビューの時刻も最後の活動に入れる", () => {
    const r = summarizeLearner(assignments, [row("a1", "2026-12-03T00:00:00Z", "graded")], 0, {
      phase: "development",
      artifacts: [artifact("2026-12-05T00:00:00Z"), artifact("2026-12-06T00:00:00Z")],
      reviews: [review("2026-12-06T00:01:00Z")],
      projectUpdatedAt: "2026-12-04T00:00:00Z",
    });
    expect(r.lastActivityAt).toBe("2026-12-06T00:01:00Z");
  });

  it("何も無ければ null", () => {
    const r = summarizeLearner(assignments, [], 0, {
      phase: "development",
      artifacts: [],
      reviews: [],
      projectUpdatedAt: null,
    });
    expect(r.lastActivityAt).toBeNull();
    expect(r.lastArtifactAt).toBeNull();
  });

  it("lastArtifactAt は成果物のいちばん新しい時刻（並びに関係なく）", () => {
    const r = summarizeLearner(assignments, [], 0, {
      phase: "development",
      artifacts: [artifact("2026-12-07T00:00:00Z"), artifact("2026-12-05T00:00:00Z")],
      reviews: [review("2026-12-09T00:00:00Z")],
    });
    expect(r.lastArtifactAt).toBe("2026-12-07T00:00:00Z");
  });

  it("基礎期なら lastArtifactAt は null", () => {
    const r = summarizeLearner(assignments, [], 0, {
      phase: "basics",
      artifacts: [artifact("2026-12-07T00:00:00Z")],
      reviews: [],
    });
    expect(r.lastArtifactAt).toBeNull();
  });
});

describe("daysSinceInTokyo", () => {
  const now = new Date("2026-12-10T03:00:00Z"); // 日本時間 12/10 12:00

  it("日本時間で同じ日なら 0", () => {
    expect(daysSinceInTokyo("2026-12-09T15:30:00Z", now)).toBe(0); // 日本時間 12/10 0:30
  });

  it("日本時間の日付で数える（UTC では同じ日でも、日本時間で前の日なら 1）", () => {
    expect(daysSinceInTokyo("2026-12-09T14:59:00Z", now)).toBe(1); // 日本時間 12/9 23:59
  });

  it("何日も前なら、その日数", () => {
    expect(daysSinceInTokyo("2026-12-03T03:00:00Z", now)).toBe(7);
  });
});

describe("developmentStageLabel", () => {
  const title = (id: string) => ({ plan: "企画", retro: "振り返り" })[id] ?? id;
  const review = (phase: "plan" | "requirements" | "design" | "tasks" | "retro") => ({
    artifact: { id: `a-${phase}`, phase, body: "b", created_at: "2026-12-02T00:00:00Z" },
    review: {
      id: `r-${phase}`,
      artifact_id: `a-${phase}`,
      phase,
      status: "ok" as const,
      result: null,
      model: "m",
      created_at: "2026-12-02T00:01:00Z",
    },
  });
  const summary = (phases: ("plan" | "requirements" | "design" | "tasks" | "retro")[]) => {
    const rows = phases.map(review);
    return summarizeLearner(assignments, [], 0, {
      phase: "development",
      artifacts: rows.map((r) => r.artifact),
      reviews: rows.map((r) => r.review),
    });
  };

  it("次のフェーズがあれば「次は…」", () => {
    expect(developmentStageLabel(summary([]), title)).toBe("開発期: 次は企画");
  });

  it("タスク分解まで済んで振り返りがまだなら、実装中（「すべてレビュー済み」とは言わない）", () => {
    const s = summary(["plan", "requirements", "design", "tasks"]);
    expect(s.retroReviewed).toBe(false);
    expect(developmentStageLabel(s, title)).toBe("開発期: 計画のレビュー済み（実装中）");
  });

  it("振り返りのレビューも済めば、振り返りまでレビュー済み", () => {
    const s = summary(["plan", "requirements", "design", "tasks", "retro"]);
    expect(s.retroReviewed).toBe(true);
    expect(developmentStageLabel(s, title)).toBe("開発期: 振り返りまでレビュー済み");
  });
});

describe("isUuid", () => {
  it("正しい uuid は true", () => {
    expect(isUuid("123e4567-e89b-12d3-a456-426614174000")).toBe(true);
  });
  it("ちがう形は false", () => {
    expect(isUuid("abc")).toBe(false);
    expect(isUuid("../x")).toBe(false);
    expect(isUuid("")).toBe(false);
  });
});

describe("draftToShow", () => {
  const draft = {
    assignment_id: "a1",
    html: "<p>hi</p>",
    css: null,
    js: null,
    updated_at: "2026-12-05T00:00:00Z",
  };

  it("書きかけが無ければ null", () => {
    expect(draftToShow(undefined, undefined)).toBeNull();
  });

  it("提出がまだ無ければ、書きかけを出す（null の欄は空の文字にする）", () => {
    expect(draftToShow(draft, undefined)).toEqual({
      html: "<p>hi</p>",
      css: "",
      js: "",
      updated_at: "2026-12-05T00:00:00Z",
    });
  });

  it("最新の提出より新しければ出し、同じか古ければ出さない", () => {
    expect(draftToShow(draft, "2026-12-04T00:00:00Z")).not.toBeNull();
    expect(draftToShow(draft, "2026-12-05T00:00:00Z")).toBeNull();
    expect(draftToShow(draft, "2026-12-06T00:00:00Z")).toBeNull();
  });

  it("中身が空白だけなら出さない", () => {
    expect(draftToShow({ ...draft, html: "  \n", css: "", js: null }, undefined)).toBeNull();
  });
});

describe("learnerAccount", () => {
  it("確認もログインもまだなら、招待は未承諾", () => {
    expect(learnerAccount({ email: "a@example.com", email_confirmed_at: null, last_sign_in_at: null })).toEqual({
      email: "a@example.com",
      accepted: false,
      lastSignInAt: null,
    });
    expect(learnerAccount({ email: "a@example.com" }).accepted).toBe(false);
  });

  it("メールの確認かログインがあれば承諾済み。最後のログインを返す", () => {
    expect(
      learnerAccount({
        email: "a@example.com",
        email_confirmed_at: "2026-12-01T00:00:00Z",
        last_sign_in_at: "2026-12-05T00:00:00Z",
      }),
    ).toEqual({ email: "a@example.com", accepted: true, lastSignInAt: "2026-12-05T00:00:00Z" });
    expect(learnerAccount({ email: "a@example.com", email_confirmed_at: "2026-12-01T00:00:00Z" }).accepted).toBe(true);
  });

  it("メールが無ければ null", () => {
    expect(learnerAccount({}).email).toBeNull();
  });
});

describe("countAiReflection", () => {
  const j = (criterionId: string, extra: Partial<Judgment>): Judgment => ({
    criterionId,
    condition: "c",
    explain: "e",
    deduct: 3,
    status: "pending",
    ...extra,
  });

  it("by ai の violated を数え、aiUnknown を別に数える。mentor・ok・pending は数えない", () => {
    const latest: Judgment[][] = [
      [j("code", { status: "violated" }), j("r", { status: "violated", by: "ai" })],
      [j("r", { status: "violated", by: "ai", aiUnknown: true })],
      [j("r", { status: "violated", by: "mentor", aiVerdict: "violated", aiUnknown: true })],
      [j("r", { status: "ok", by: "ai" })],
      [j("r", { status: "pending" })],
      [j("r", { status: "violated", by: "rule" })],
      [],
    ];
    expect(countAiReflection(latest)).toEqual({ aiViolatedCount: 2, aiUnknownCount: 1 });
  });

  it("何も無ければ 0", () => {
    expect(countAiReflection([])).toEqual({ aiViolatedCount: 0, aiUnknownCount: 0 });
  });
});

describe("showJudgeForm", () => {
  const base = { criterionId: "r", condition: "c", explain: "e", deduct: 3 };
  it("pending と、by が ai・rule・mentor の判定に出す。プログラムの判定には出さない", () => {
    expect(showJudgeForm({ ...base, status: "pending" })).toBe(true);
    expect(showJudgeForm({ ...base, status: "ok", by: "ai" })).toBe(true);
    expect(showJudgeForm({ ...base, status: "violated", by: "rule" })).toBe(true);
    // メンターはいつでも書きかえられる（設計書のゴール 5）
    expect(showJudgeForm({ ...base, status: "ok", by: "mentor" })).toBe(true);
    expect(showJudgeForm({ ...base, status: "violated", by: "mentor" })).toBe(true);
    expect(showJudgeForm({ ...base, status: "violated" })).toBe(false);
    expect(showJudgeForm({ ...base, status: "ok" })).toBe(false);
  });
});

describe("todayAiUsage（今日の AI の利用）", () => {
  // 日本時間 2026-12-10 12:00
  const now = new Date("2026-12-10T03:00:00Z");

  it("日本時間の今日のヒントの質問とレビューだけを数え、使えなかったレビューも数える", () => {
    const hints = [
      "2026-12-09T14:59:59Z", // 日本時間 12/9 23:59（昨日）
      "2026-12-09T15:00:00Z", // 日本時間 12/10 0:00（今日）
      "2026-12-10T02:00:00Z",
    ];
    const reviews = [
      { status: "ok" as const, created_at: "2026-12-09T10:00:00Z" },
      { status: "ok" as const, created_at: "2026-12-10T01:00:00Z" },
      { status: "unavailable" as const, created_at: "2026-12-10T02:30:00Z" },
      { status: "unavailable" as const, created_at: "2026-12-08T02:30:00Z" },
    ];
    expect(todayAiUsage(hints, reviews, now)).toEqual({ hints: 2, reviews: 2, unavailable: 1 });
  });

  it("何も無ければ 0", () => {
    expect(todayAiUsage([], [], now)).toEqual({ hints: 0, reviews: 0, unavailable: 0 });
  });
});

describe("aiUsageLabel", () => {
  it("ヒントとレビューを 1 日の上限と並べて出す", () => {
    expect(aiUsageLabel({ hints: 3, reviews: 2, unavailable: 0 })).toBe("ヒント 3 / 30・レビュー 2 / 20");
  });

  it("AI が使えなかったレビューがあれば、その数も出す", () => {
    expect(aiUsageLabel({ hints: 0, reviews: 4, unavailable: 2 })).toBe(
      "ヒント 0 / 30・レビュー 4 / 20（うち AI が使えなかった 2）",
    );
  });
});
