import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Assignment } from "@/lib/content/schema";
import type { PreviousSubmission } from "@/lib/grading/reflection-plan";
import type { ReflectionGradeOutcome } from "@/lib/grading/reflection-service";
import { handleSubmission, type NewSubmissionRow, type SubmissionDeps } from "@/lib/submissions/handle";

const assignment: Assignment = {
  id: "html-01-heading",
  title: "見出し",
  day: 1,
  order: 0,
  points: 100,
  statement: "s",
  writeIn: "html",
  lesson: "day1-html",
  reflectionPrompt: "r",
  starter: { html: "", css: "", js: "" },
  track: "core",
  contentVersion: "abc123def456",
  criteria: [
    {
      id: "h1",
      condition: "h1 がある",
      deduct: 30,
      explain: "見出しには h1 を使います",
      check: { type: "html_has", selector: "h1" },
    },
    {
      id: "p",
      condition: "p がある",
      deduct: 20,
      explain: "段落には p を使います",
      check: { type: "html_has", selector: "p" },
    },
  ],
};

const validBody = {
  assignmentId: "html-01-heading",
  html: "<h1>こんにちは</h1>",
  css: "",
  js: "console.log(1)",
  reflection: "考察です",
  run: { logs: ["1"], errors: [], bodyText: "こんにちは", timedOut: false },
};

interface Fake {
  deps: SubmissionDeps;
  inserted: NewSubmissionRow[];
  countCalls: { userId: string; todayTokyo: string }[];
}

function fakeDeps(o: { count?: number; now?: string } = {}): Fake {
  const inserted: NewSubmissionRow[] = [];
  const countCalls: { userId: string; todayTokyo: string }[] = [];
  const deps: SubmissionDeps = {
    getAssignment: (id) => (id === assignment.id ? assignment : null),
    countTodaysSubmissions: async (userId, todayTokyo) => {
      countCalls.push({ userId, todayTokyo });
      return o.count ?? 0;
    },
    insertSubmission: async (row) => {
      inserted.push(row);
      return { id: "sub-1", createdAt: "2026-12-03T05:00:00.000Z" };
    },
    now: () => new Date(o.now ?? "2026-12-03T05:00:00.000Z"),
  };
  return { deps, inserted, countCalls };
}

const BAD_REQUEST = "提出内容が大きすぎるか、形が正しくありません";

describe("handleSubmission", () => {
  test("正常な提出は採点して保存し 201", async () => {
    const f = fakeDeps();
    const res = await handleSubmission(f.deps, "user-1", validBody);

    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(res.body.id).toBe("sub-1");
    expect(res.body.createdAt).toBe("2026-12-03T05:00:00.000Z");
    expect(res.body.result.score).toBe(80);
    expect(res.body.result.maxScore).toBe(100);
    expect(res.body.result.status).toBe("graded");

    expect(f.inserted).toHaveLength(1);
    const row = f.inserted[0];
    expect(row).toEqual({
      user_id: "user-1",
      assignment_id: "html-01-heading",
      content_version: "abc123def456",
      html: validBody.html,
      css: validBody.css,
      js: validBody.js,
      reflection: validBody.reflection,
      run_result: validBody.run,
      judgments: res.body.result.judgments,
      score: 80,
      max_score: 100,
      status: "graded",
    });
    expect(row.judgments.map((j) => [j.criterionId, j.status])).toEqual([
      ["h1", "ok"],
      ["p", "violated"],
    ]);
    expect(row.judgments[1]).toMatchObject({ condition: "p がある", deduct: 20, explain: "段落には p を使います" });
  });

  test("本文の userId は無視してセッションの userId で保存する", async () => {
    const f = fakeDeps();
    const res = await handleSubmission(f.deps, "user-1", {
      ...validBody,
      userId: "attacker",
      user_id: "attacker",
      score: 100,
      status: "graded",
    });
    expect(res.status).toBe(201);
    expect(f.inserted[0].user_id).toBe("user-1");
    expect(f.inserted[0].score).toBe(80);
    expect(f.countCalls[0].userId).toBe("user-1");
    expect(JSON.stringify(f.inserted[0])).not.toContain("attacker");
  });

  test("存在しない課題は 404", async () => {
    const f = fakeDeps();
    const res = await handleSubmission(f.deps, "user-1", { ...validBody, assignmentId: "nope" });
    expect(res).toEqual({ status: 404, body: { message: "課題が見つかりません" } });
    expect(f.inserted).toHaveLength(0);
  });

  test("JS が 50,000 文字を超えたら 400", async () => {
    const f = fakeDeps();
    const res = await handleSubmission(f.deps, "user-1", { ...validBody, js: "a".repeat(50_001) });
    expect(res).toEqual({ status: 400, body: { message: BAD_REQUEST } });
    expect(f.inserted).toHaveLength(0);
  });

  test("JS がちょうど 50,000 文字なら受け付ける", async () => {
    const f = fakeDeps();
    const res = await handleSubmission(f.deps, "user-1", { ...validBody, js: "a".repeat(50_000) });
    expect(res.status).toBe(201);
  });

  test("考察が 5,000 文字を超えたら 400", async () => {
    const f = fakeDeps();
    const res = await handleSubmission(f.deps, "user-1", { ...validBody, reflection: "あ".repeat(5_001) });
    expect(res).toEqual({ status: 400, body: { message: BAD_REQUEST } });
  });

  test.each([
    ["null", null],
    ["文字列", "hello"],
    ["配列", [validBody]],
    ["run が無い", { ...validBody, run: undefined }],
    ["html が数値", { ...validBody, html: 1 }],
    ["logs に数値", { ...validBody, run: { ...validBody.run, logs: [1] } }],
    ["timedOut が文字列", { ...validBody, run: { ...validBody.run, timedOut: "no" } }],
  ])("形が正しくない本文（%s）は 400", async (_name, body) => {
    const f = fakeDeps();
    const res = await handleSubmission(f.deps, "user-1", body);
    expect(res).toEqual({ status: 400, body: { message: BAD_REQUEST } });
    expect(f.inserted).toHaveLength(0);
  });

  test("今日すでに 50 回なら 429（日本時間の日付で数える）", async () => {
    // UTC では 12/3 の 15:30 だが、日本時間では 12/4 の 0:30
    const f = fakeDeps({ count: 50, now: "2026-12-03T15:30:00.000Z" });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res).toEqual({
      status: 429,
      body: { message: "今日の提出回数の上限（50回）に達しました。明日また提出してください" },
    });
    expect(f.countCalls).toEqual([{ userId: "user-1", todayTokyo: "2026-12-04" }]);
    expect(f.inserted).toHaveLength(0);
  });

  test("今日 49 回目までなら受け付ける", async () => {
    const f = fakeDeps({ count: 49 });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
  });

  test("run.logs が 300 件あっても 200 件に切り詰めて受け付ける", async () => {
    const f = fakeDeps();
    const logs = Array.from({ length: 300 }, (_, i) => String(i));
    const res = await handleSubmission(f.deps, "user-1", { ...validBody, run: { ...validBody.run, logs } });
    expect(res.status).toBe(201);
    expect(f.inserted[0].run_result.logs).toEqual(logs.slice(0, 200));
  });

  test("run の各行は 1000 文字、bodyText は 20,000 文字に切り詰めて保存する", async () => {
    const f = fakeDeps();
    const res = await handleSubmission(f.deps, "user-1", {
      ...validBody,
      run: {
        logs: ["x".repeat(1500)],
        errors: Array.from({ length: 250 }, () => "e".repeat(1200)),
        bodyText: "b".repeat(25_000),
        timedOut: true,
      },
    });
    expect(res.status).toBe(201);
    const run = f.inserted[0].run_result;
    expect(run.logs).toEqual(["x".repeat(1000)]);
    expect(run.errors).toHaveLength(200);
    expect(run.errors.every((e) => e.length === 1000)).toBe(true);
    expect(run.bodyText).toHaveLength(20_000);
    expect(run.timedOut).toBe(true);
  });

  test("考察の基準（ai）があれば partial で保存する", async () => {
    const withAi: Assignment = {
      ...assignment,
      criteria: [...assignment.criteria, { id: "ai", condition: "考察", deduct: 10, explain: "e", check: { type: "ai" } }],
    };
    const f = fakeDeps();
    const deps = { ...f.deps, getAssignment: () => withAi };
    const res = await handleSubmission(deps, "user-1", validBody);
    expect(res.status).toBe(201);
    expect(f.inserted[0].status).toBe("partial");
    expect(f.inserted[0].judgments.at(-1)?.status).toBe("pending");
  });
});

// --- 考察の AI 採点（Task 11） ---

const aiAssignment: Assignment = {
  ...assignment,
  criteria: [...assignment.criteria, { id: "ai", condition: "考察", deduct: 10, explain: "e", check: { type: "ai" } }],
};

const NOW = "2026-12-03T05:00:00.000Z";

interface AiFake extends Fake {
  calls: string[];
  gradeInputs: unknown[];
}

type AiDepName = "findLatestSubmission" | "countReflectionAiToday" | "gradeReflection" | "hasAiKey";

function aiDeps(
  o: {
    previous?: PreviousSubmission | null | Error;
    counts?: { mine: number; all: number } | Error;
    hasKey?: boolean | Error;
    grade?: ReflectionGradeOutcome | Error;
    omit?: AiDepName[];
  } = {},
): AiFake {
  const base = fakeDeps({ now: NOW });
  const calls: string[] = [];
  const gradeInputs: unknown[] = [];
  const deps: SubmissionDeps = {
    ...base.deps,
    getAssignment: (id) => (id === aiAssignment.id ? aiAssignment : null),
    insertSubmission: async (row) => {
      calls.push("insert");
      return base.deps.insertSubmission(row);
    },
    findLatestSubmission: async () => {
      calls.push("findLatest");
      if (o.previous instanceof Error) throw o.previous;
      return o.previous ?? null;
    },
    countReflectionAiToday: async () => {
      calls.push("count");
      if (o.counts instanceof Error) throw o.counts;
      return o.counts ?? { mine: 0, all: 0 };
    },
    gradeReflection: async (input) => {
      calls.push("grade");
      gradeInputs.push(input);
      if (o.grade instanceof Error) throw o.grade;
      if (o.grade === undefined) throw new Error("grade の返り値が決まっていません");
      return o.grade;
    },
    hasAiKey: () => {
      calls.push("hasKey");
      if (o.hasKey instanceof Error) throw o.hasKey;
      return o.hasKey ?? true;
    },
  };
  for (const k of o.omit ?? []) delete deps[k];
  return { ...base, deps, calls, gradeInputs };
}

const aiOf = (row: NewSubmissionRow) => row.judgments.find((j) => j.criterionId === "ai")!;

function gradedOutcome(): ReflectionGradeOutcome {
  return {
    kind: "done",
    result: {
      judgments: [
        { criterionId: "h1", condition: "h1 がある", explain: "見出しには h1 を使います", deduct: 30, status: "ok" },
        { criterionId: "p", condition: "p がある", explain: "段落には p を使います", deduct: 20, status: "violated" },
        { criterionId: "ai", condition: "考察", explain: "e", deduct: 10, status: "ok", by: "ai", aiRev: 2 },
      ],
      score: 80,
      maxScore: 100,
      status: "graded",
    },
    createdAt: NOW,
    reflectionAi: { kind: "judged_ai", canRetry: false },
  };
}

const previous: PreviousSubmission = {
  id: "prev-1",
  contentVersion: aiAssignment.contentVersion,
  reflection: validBody.reflection,
  judgments: [{ criterionId: "ai", status: "ok", by: "ai", note: "よく書けています", aiModel: "test-model" }],
};

describe("handleSubmission と考察の AI 採点", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  test("AI 成功 → 201・graded、insert は予約（running・aiRev 1）入りで 1 回、そのあと gradeReflection", async () => {
    const f = aiDeps({ grade: gradedOutcome() });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(f.inserted).toHaveLength(1);
    const row = f.inserted[0];
    expect(row.status).toBe("partial");
    expect(aiOf(row)).toMatchObject({
      status: "pending",
      aiRev: 1,
      aiTries: [{ at: NOW, on: "2026-12-03", result: "running" }],
    });
    expect(f.calls.indexOf("insert")).toBeLessThan(f.calls.indexOf("grade"));
    expect(f.gradeInputs).toEqual([{ submissionId: "sub-1", userId: "user-1", trigger: "submit" }]);
    expect(res.body.result.status).toBe("graded");
    expect(res.body.result.score).toBe(80);
    expect(res.body.reflectionAi).toEqual({ kind: "judged_ai", canRetry: false });
    expect(res.body.id).toBe("sub-1");
    expect(res.body.createdAt).toBe(NOW);
  });

  test("gradeReflection が投げる → 201・partial・insert 済み・reflectionAi は running", async () => {
    const f = aiDeps({ grade: new Error("boom") });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(f.inserted).toHaveLength(1);
    expect(res.body.result.status).toBe("partial");
    expect(res.body.result.judgments).toEqual(f.inserted[0].judgments);
    expect(res.body.reflectionAi.kind).toBe("running");
    expect(console.error).toHaveBeenCalled();
  });

  test("gradeReflection が refused → 201・insert した結果", async () => {
    const f = aiDeps({ grade: { kind: "refused", reason: "running" } });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(res.body.result.status).toBe("partial");
    expect(res.body.result.judgments).toEqual(f.inserted[0].judgments);
    expect(res.body.result.score).toBe(f.inserted[0].score);
    expect(res.body.reflectionAi.kind).toBe("running");
  });

  test("新しい deps が無い → 今と同じ（pending・partial）で gradeReflection を呼ばない", async () => {
    const f = fakeDeps({ now: NOW });
    const deps = { ...f.deps, getAssignment: () => aiAssignment };
    const res = await handleSubmission(deps, "user-1", validBody);
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(f.inserted[0].status).toBe("partial");
    const j = aiOf(f.inserted[0]);
    expect(j.status).toBe("pending");
    expect(j.aiTries).toBeUndefined();
    expect(j.aiRev).toBeUndefined();
    expect(res.body.reflectionAi).toEqual({ kind: "retry", canRetry: true });
  });

  test("空の考察 → rule の ✗ で graded、findLatestSubmission も gradeReflection も呼ばない", async () => {
    const f = aiDeps({ grade: gradedOutcome() });
    const res = await handleSubmission(f.deps, "user-1", { ...validBody, reflection: " 　\n" });
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(aiOf(f.inserted[0])).toMatchObject({ status: "violated", by: "rule", note: "考察が書かれていません" });
    expect(f.inserted[0].status).toBe("graded");
    expect(f.inserted[0].score).toBe(70);
    expect(res.body.result.status).toBe("graded");
    expect(res.body.reflectionAi.kind).toBe("judged_rule");
    expect(f.calls).not.toContain("findLatest");
    expect(f.calls).not.toContain("grade");
  });

  test("考察が前と同じ → copied、gradeReflection を呼ばない", async () => {
    const f = aiDeps({ previous, grade: gradedOutcome() });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(aiOf(f.inserted[0])).toMatchObject({ status: "ok", by: "ai", aiCopiedFrom: "prev-1", aiTries: [] });
    expect(f.inserted[0].status).toBe("graded");
    expect(res.body.reflectionAi.kind).toBe("judged_ai");
    expect(f.calls).not.toContain("grade");
  });

  test("考察が前と同じ → countReflectionAiToday を呼ばない（copied が先に決まる）", async () => {
    const f = aiDeps({ previous, grade: gradedOutcome() });
    await handleSubmission(f.deps, "user-1", validBody);
    expect(f.calls).not.toContain("count");
  });

  test("上限 → daily_cap、gradeReflection を呼ばない", async () => {
    const f = aiDeps({ counts: { mine: 8, all: 8 }, grade: gradedOutcome() });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(aiOf(f.inserted[0])).toMatchObject({ status: "pending", aiTries: [{ result: "daily_cap" }] });
    expect(res.body.reflectionAi.kind).toBe("day");
    expect(f.calls).not.toContain("grade");
  });

  test("hasAiKey が false → no_key、gradeReflection も countReflectionAiToday も呼ばない", async () => {
    const f = aiDeps({ hasKey: false, grade: gradedOutcome() });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(aiOf(f.inserted[0])).toMatchObject({ status: "pending", aiTries: [{ result: "no_key" }] });
    expect(res.body.reflectionAi.kind).toBe("mentor");
    expect(f.calls).not.toContain("grade");
    expect(f.calls).not.toContain("count");
  });

  test("hasAiKey が投げる → キーが無いとみなす（no_key）", async () => {
    const f = aiDeps({ hasKey: new Error("env"), grade: gradedOutcome() });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
    expect(aiOf(f.inserted[0]).aiTries).toMatchObject([{ result: "no_key" }]);
    expect(f.calls).not.toContain("grade");
  });

  test("findLatestSubmission は insert より前に呼ばれる", async () => {
    const f = aiDeps({ grade: gradedOutcome() });
    await handleSubmission(f.deps, "user-1", validBody);
    expect(f.calls.filter((c) => c !== "hasKey")).toEqual(["findLatest", "count", "insert", "grade"]);
  });

  test("findLatestSubmission が投げる → 201・partial・insert 済み（考察は pending）。countReflectionAiToday も gradeReflection も呼ばない", async () => {
    const f = aiDeps({ previous: new Error("db down"), grade: gradedOutcome() });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(f.inserted).toHaveLength(1);
    expect(f.inserted[0].status).toBe("partial");
    const j = aiOf(f.inserted[0]);
    expect(j.status).toBe("pending");
    expect(j.aiTries).toBeUndefined();
    expect(res.body.result.status).toBe("partial");
    expect(f.calls).not.toContain("count");
    expect(f.calls).not.toContain("grade");
    expect(console.error).toHaveBeenCalled();
  });

  test("countReflectionAiToday が投げる → 201・partial・insert 済み、gradeReflection は呼ばない", async () => {
    const f = aiDeps({ counts: new Error("db down"), grade: gradedOutcome() });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(f.inserted).toHaveLength(1);
    expect(f.inserted[0].status).toBe("partial");
    expect(aiOf(f.inserted[0]).aiTries).toBeUndefined();
    expect(f.calls).not.toContain("grade");
    expect(console.error).toHaveBeenCalled();
  });

  test("gradeReflection と hasAiKey はあるが countReflectionAiToday が無い → 今と同じ pending で、AI も no_key も書かない", async () => {
    const f = aiDeps({ hasKey: false, grade: gradedOutcome(), omit: ["countReflectionAiToday"] });
    const res = await handleSubmission(f.deps, "user-1", validBody);
    expect(res.status).toBe(201);
    const j = aiOf(f.inserted[0]);
    expect(j.status).toBe("pending");
    expect(j.aiTries).toBeUndefined();
    expect(j.aiRev).toBeUndefined();
    expect(f.calls).not.toContain("grade");
  });

  test("考察の基準が無い課題 → findLatestSubmission も AI も呼ばず、reflectionAi は none", async () => {
    const f = aiDeps({ grade: gradedOutcome() });
    const deps = { ...f.deps, getAssignment: () => assignment };
    const res = await handleSubmission(deps, "user-1", validBody);
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    expect(res.body.reflectionAi).toEqual({ kind: "none", canRetry: false });
    expect(f.calls).toEqual(["insert"]);
  });
});
