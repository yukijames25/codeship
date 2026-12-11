import { beforeEach, describe, expect, test, vi } from "vitest";

const getUserIdOrNull = vi.fn<() => Promise<string | null>>();
const gradeReflection = vi.fn();
const createReflectionServiceDeps = vi.fn(() => ({ fake: true }));

vi.mock("@/lib/auth", () => ({ getUserIdOrNull }));
vi.mock("@/lib/grading/reflection-service", () => ({ gradeReflection }));
vi.mock("@/lib/grading/reflection-store", () => ({ createReflectionServiceDeps }));

const route = await import("@/app/api/submissions/[id]/reflection/route");

const ID = "11111111-2222-4333-8444-555555555555";

function post(headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost/api/submissions/${ID}/reflection`, {
    method: "POST",
    headers: { host: "localhost", ...headers },
  });
}

function ctx(id: string = ID): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

const result = { judgments: [], score: 3, maxScore: 5, status: "graded" as const };
const reflectionAi = { kind: "done", canRetry: false };

beforeEach(() => {
  getUserIdOrNull.mockReset();
  getUserIdOrNull.mockResolvedValue("user-1");
  gradeReflection.mockReset();
  createReflectionServiceDeps.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/submissions/[id]/reflection", () => {
  test("キャッシュしない・60 秒まで", () => {
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.maxDuration).toBe(60);
  });

  test("別のオリジン → 403、セッション無し → 401", async () => {
    const cross = await route.POST(post({ origin: "https://evil.example" }), ctx());
    expect(cross.status).toBe(403);
    expect(await cross.json()).toEqual({ message: "不正なリクエストです" });

    getUserIdOrNull.mockResolvedValue(null);
    const anon = await route.POST(post(), ctx());
    expect(anon.status).toBe(401);
    expect(await anon.json()).toEqual({ message: "ログインしてください" });
    expect(gradeReflection).not.toHaveBeenCalled();
  });

  test("UUID でない id → 404 で gradeReflection を呼ばない", async () => {
    const res = await route.POST(post(), ctx("not-a-uuid"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      message: "この提出が見つかりませんでした。ページを読みこみ直してください",
      reason: "not_found",
    });
    expect(gradeReflection).not.toHaveBeenCalled();
  });

  test("done → 200 と result・reflectionAi", async () => {
    gradeReflection.mockResolvedValue({ kind: "done", result, createdAt: "t", reflectionAi });
    const res = await route.POST(post(), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ result, reflectionAi });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test.each([
    ["not_found", 404, "この提出が見つかりませんでした。ページを読みこみ直してください"],
    ["not_latest", 409, "このあとに新しい提出があります。いちばん新しい提出で押してください"],
    ["too_old", 409, "前の提出なので、考察はメンターが読んで判定します"],
    ["running", 409, "いま採点しています。少し待ってから、ページを読みこみ直してください"],
    ["row_cap", 429, "この提出の考察は、自動の採点を 3 回ためしました。メンターが読んで判定します"],
    ["daily_cap", 429, "今日は考察の自動の採点ができません。明日もう一度押すか、メンターが読むのを待ってください"],
    ["cooldown", 429, "AI が混んでいます。1 分ほど待ってから押してください"],
  ])("%s → %i と文", async (reason, status, message) => {
    gradeReflection.mockResolvedValue({ kind: "refused", reason });
    const res = await route.POST(post(), ctx());
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ message, reason });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("gradeReflection が投げる → 500 と SERVER_ERROR_MESSAGE", async () => {
    gradeReflection.mockRejectedValue(new Error("db password is hunter2"));
    const res = await route.POST(post(), ctx());
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ message: "提出を保存できませんでした。もう一度試してください" });
    expect(text).not.toContain("hunter2");
  });

  test("userId はセッションの値で、trigger は retry", async () => {
    gradeReflection.mockResolvedValue({ kind: "done", result, createdAt: "t", reflectionAi });
    await route.POST(post(), ctx());
    expect(gradeReflection).toHaveBeenCalledWith(
      { fake: true },
      { submissionId: ID, userId: "user-1", trigger: "retry" },
    );
  });
});
