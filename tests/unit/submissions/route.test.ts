import { beforeEach, describe, expect, test, vi } from "vitest";

const getUserIdOrNull = vi.fn<() => Promise<string | null>>();
const handleSubmission = vi.fn();
const createSubmissionDeps = vi.fn(() => ({ fake: true }));

vi.mock("@/lib/auth", () => ({ getUserIdOrNull }));
vi.mock("@/lib/submissions/handle", () => ({ handleSubmission }));
vi.mock("@/lib/submissions/supabase-deps", () => ({ createSubmissionDeps }));

const route = await import("@/app/api/submissions/route");

function post(body: string): Request {
  return new Request("http://localhost/api/submissions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

beforeEach(() => {
  getUserIdOrNull.mockReset();
  getUserIdOrNull.mockResolvedValue("user-1");
  handleSubmission.mockReset();
  createSubmissionDeps.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/submissions", () => {
  test("キャッシュしない（dynamic）", () => {
    expect(route.dynamic).toBe("force-dynamic");
  });

  test("セッションが無ければ 401 で、処理しない", async () => {
    getUserIdOrNull.mockResolvedValue(null);
    const res = await route.POST(post("{}"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: "ログインしてください" });
    expect(handleSubmission).not.toHaveBeenCalled();
  });

  test("JSON でなければ 400", async () => {
    const res = await route.POST(post("not json"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ message: "提出内容が大きすぎるか、形が正しくありません" });
    expect(handleSubmission).not.toHaveBeenCalled();
  });

  test("セッションの userId と本文をそのまま handleSubmission に渡し、結果を返す", async () => {
    handleSubmission.mockResolvedValue({ status: 201, body: { id: "s1", createdAt: "t", result: { score: 1 } } });
    const res = await route.POST(post(JSON.stringify({ userId: "attacker", a: 1 })));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "s1", createdAt: "t", result: { score: 1 } });
    expect(handleSubmission).toHaveBeenCalledWith({ fake: true }, "user-1", { userId: "attacker", a: 1 });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("予期しないエラーは 500 で、中身を漏らさない", async () => {
    handleSubmission.mockRejectedValue(new Error("db password is hunter2"));
    const res = await route.POST(post("{}"));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ message: "提出を保存できませんでした。もう一度試してください" });
    expect(text).not.toContain("hunter2");
  });

  test("セッションの確認で失敗しても 500", async () => {
    getUserIdOrNull.mockRejectedValue(new Error("env missing"));
    const res = await route.POST(post("{}"));
    expect(res.status).toBe(500);
  });
});
