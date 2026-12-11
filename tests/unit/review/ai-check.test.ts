import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const MFA_PENDING_MESSAGE = "確認コードの入力がまだです。ページを読みなおしてください。";
const getMentorAccess = vi.fn<() => Promise<"ok" | "signed_out" | "not_mentor" | "mfa">>();
const requireMentor = vi.fn();
vi.mock("@/lib/auth", () => ({ getMentorAccess, requireMentor, MFA_PENDING_MESSAGE }));

const { checkAi } = await import("@/app/mentor/ai-check/actions");
const { default: MentorAiCheckPage } = await import("@/app/mentor/ai-check/page");

const KEY = "gsk_secret_key_value";
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("GROQ_API_KEY", KEY);
  vi.stubEnv("AI_REVIEW_URL", "");
  vi.stubEnv("AI_REVIEW_MODEL", "");
  vi.stubEnv("AI_HINT_MODEL", "");
  getMentorAccess.mockReset();
  getMentorAccess.mockResolvedValue("ok");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("checkAi（AI の接続確認）", () => {
  test("動けばモデル名を出す。レビューと同じ呼び先に、短い依頼を1回だけ送る", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] })));
    const r = await checkAi();
    expect(r).toEqual({ ok: true, message: "動きました（openai/gpt-oss-120b）" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    const body = JSON.parse(String(init?.body));
    expect(body.max_tokens).toBe(16);
    expect(body.messages[0].content).toBe("OK とだけ返してください");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  test("AI_REVIEW_URL・AI_REVIEW_MODEL があればそれを使う", async () => {
    vi.stubEnv("AI_REVIEW_URL", "https://ai.example.com/v1/chat");
    vi.stubEnv("AI_REVIEW_MODEL", "my-model");
    fetchMock.mockResolvedValue(new Response("{}"));
    expect(await checkAi()).toEqual({ ok: true, message: "動きました（my-model）" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://ai.example.com/v1/chat");
  });

  test("鍵が無ければ呼ばずに伝える", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    expect(await checkAi()).toEqual({
      ok: false,
      message: "キーが設定されていません（Vercel の GROQ_API_KEY を確認し、再デプロイしてください）",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("429 で retry-after が短い・無いなら、1 分の枠と伝える（本文は出さない）", async () => {
    fetchMock.mockResolvedValue(new Response("rate limit body " + KEY, { status: 429 }));
    const msg = "1 分の回数制限にかかりました。1 分ほど待てば直ります";
    expect(await checkAi()).toEqual({ ok: false, message: msg });
    fetchMock.mockResolvedValue(
      new Response("rate limit body " + KEY, { status: 429, headers: { "retry-after": "30" } }),
    );
    expect(await checkAi()).toEqual({ ok: false, message: msg });
  });

  test("429 で retry-after が長いなら、今日の無料枠を使い切ったと伝える（本文は出さない）", async () => {
    fetchMock.mockResolvedValue(
      new Response("rate limit body " + KEY, { status: 429, headers: { "retry-after": "3600" } }),
    );
    const r = await checkAi();
    expect(r).toEqual({ ok: false, message: "今日の無料枠を使い切りました。明日まで待ってください" });
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  test("401 はキーが正しくないと伝え、鍵も応答本文も出さない", async () => {
    fetchMock.mockResolvedValue(new Response(`invalid key ${KEY}`, { status: 401 }));
    const r = await checkAi();
    expect(r.ok).toBe(false);
    expect(r.message).toContain("HTTP 401");
    expect(r.message).toContain("キーが正しくありません");
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  test("500 は HTTP ステータスだけを出し、鍵も応答本文も出さない", async () => {
    fetchMock.mockResolvedValue(new Response(`internal detail ${KEY}`, { status: 500 }));
    const r = await checkAi();
    expect(r).toEqual({ ok: false, message: "エラー（HTTP 500）" });
    expect(JSON.stringify(r)).not.toContain(KEY);
    expect(JSON.stringify(r)).not.toContain("internal detail");
  });

  test("例外は種類だけを出す", async () => {
    fetchMock.mockRejectedValue(new DOMException(`timed out ${KEY}`, "TimeoutError"));
    const r = await checkAi();
    expect(r).toEqual({ ok: false, message: "エラー（TimeoutError）" });
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  test("AI_HINT_MODEL が無い・レビューと同じなら、ヒントの分は送らない（1 回だけ）", async () => {
    fetchMock.mockImplementation(async () => new Response("{}"));
    vi.stubEnv("AI_HINT_MODEL", "  ");
    expect(await checkAi()).toEqual({ ok: true, message: "動きました（openai/gpt-oss-120b）" });
    vi.stubEnv("AI_HINT_MODEL", "openai/gpt-oss-120b");
    expect(await checkAi()).toEqual({ ok: true, message: "動きました（openai/gpt-oss-120b）" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("AI_HINT_MODEL があれば、ヒントのモデルも確かめ、2 行で出す", async () => {
    vi.stubEnv("AI_HINT_MODEL", " hint-model ");
    fetchMock.mockImplementation(async () => new Response("{}"));
    expect(await checkAi()).toEqual({
      ok: true,
      message: "レビュー: 動きました（openai/gpt-oss-120b）\nヒント: 動きました（hint-model）",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const models = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).model);
    expect(models.sort()).toEqual(["hint-model", "openai/gpt-oss-120b"]);
  });

  test("ヒントのモデルだけ失敗しても ok:false にし、鍵も応答本文も出さない", async () => {
    vi.stubEnv("AI_HINT_MODEL", "typo-model");
    fetchMock.mockImplementation(async (_url, init) =>
      JSON.parse(String(init?.body)).model === "typo-model"
        ? new Response(`model not found ${KEY}`, { status: 404 })
        : new Response("{}"),
    );
    const r = await checkAi();
    expect(r).toEqual({
      ok: false,
      message: "レビュー: 動きました（openai/gpt-oss-120b）\nヒント: エラー（HTTP 404）",
    });
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  test("メンターでなければ断り、AI を呼ばない", async () => {
    getMentorAccess.mockResolvedValue("not_mentor");
    expect(await checkAi()).toEqual({ ok: false, message: "この操作はメンターだけができます" });
    getMentorAccess.mockResolvedValue("signed_out");
    expect(await checkAi()).toEqual({ ok: false, message: "ログインが切れました。もう一度ログインしてください" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("確認コードの入力がまだ（mfa）なら断り、AI を呼ばない", async () => {
    getMentorAccess.mockResolvedValue("mfa");
    expect(await checkAi()).toEqual({ ok: false, message: MFA_PENDING_MESSAGE });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("/mentor/ai-check のページ", () => {
  test("メンターでなければ requireMentor が止める（404）。ページを開いただけでは AI を呼ばない", async () => {
    requireMentor.mockRejectedValueOnce(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(MentorAiCheckPage()).rejects.toThrow("404");
    requireMentor.mockResolvedValueOnce({ userId: "m1", profile: { role: "mentor", display_name: "Yuki" } });
    await MentorAiCheckPage();
    expect(requireMentor).toHaveBeenCalledTimes(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
