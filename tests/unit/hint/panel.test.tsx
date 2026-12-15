import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskHintInput, AskHintResult } from "@/lib/hint/ask";
import {
  HINT_CLIENT_TIMEOUT,
  HINT_DAILY_LIMIT_TEXT,
  HINT_INTRO,
  HINT_NO_REPLY,
  HINT_SEND_FAILED,
  HINT_THINKING,
  HintAnswerText,
  HintPanelView,
  PHASE_HINT_COPY,
  HINT_COPY,
  canSend,
  hintConversationKey,
  hintReducer,
  postHint,
  shouldForgetConversation,
  initialHintState,
  loadedItems,
  msUntilNextTokyoDay,
  questionLength,
  sendHint,
  type HintAction,
  type HintState,
} from "@/app/development/project/hint-panel";
import { HINT_QUESTION_MAX } from "@/config/limits";
import { CONVERSATION_NOT_FOUND, HINT_AI_NOTICE, LOAD_FAILED, SESSION_EXPIRED } from "@/lib/hint/messages";

const CONV = "11111111-2222-3333-4444-555555555555";
const CODE_ONLY = "ヒントにできませんでした。聞き方を変えてみてください";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** reducer をそのまま使う、画面の代わり */
function store(start: HintState = initialHintState) {
  let state = start;
  const actions: HintAction[] = [];
  return {
    get: () => state,
    actions,
    dispatch: (a: HintAction) => {
      actions.push(a);
      state = hintReducer(state, a);
    },
  };
}

const sending = (s: HintState) => s.pending !== null;

describe("hintReducer", () => {
  it("送ると質問が一覧に出て送っている状態になり、答えが来たら AI の返事を足して戻る", () => {
    let s = hintReducer(initialHintState, { type: "send", question: "どこを見ればいい？" });
    expect(s.items).toEqual([{ id: "local-1-q", kind: "user", body: "どこを見ればいい？" }]);
    expect(s.pending).toBe(1);
    s = hintReducer(s, { type: "answered", request: 1, conversationId: CONV, answer: "ヒント", remaining: 29 });
    expect(s.pending).toBeNull();
    expect(s.conversationId).toBe(CONV);
    expect(s.remaining).toBe(29);
    expect(s.items.map((i) => i.kind)).toEqual(["user", "assistant"]);
  });

  it("失敗でも送っている状態から戻り、文をお知らせとして出す。会話が返れば続けて使う", () => {
    let s = hintReducer(initialHintState, { type: "send", question: "q" });
    s = hintReducer(s, { type: "failed", request: 1, message: CODE_ONLY, remaining: 28, conversationId: CONV });
    expect(s.pending).toBeNull();
    expect(s.items[1]).toEqual({ id: "local-1-n", kind: "notice", body: CODE_ONLY });
    expect(s.conversationId).toBe(CONV);
    expect(s.remaining).toBe(28);
    // 会話も回数も返らない失敗では、前の値を残す
    s = hintReducer(s, { type: "send", question: "q2" });
    s = hintReducer(s, { type: "failed", request: 2, message: "だめ" });
    expect(s.conversationId).toBe(CONV);
    expect(s.remaining).toBe(28);
  });

  it("送っているあいだは次を受けつけず、ちがう番号の（遅れて届いた）結果は無視する", () => {
    const s = hintReducer(initialHintState, { type: "send", question: "q" });
    expect(hintReducer(s, { type: "send", question: "q2" })).toBe(s);
    expect(hintReducer(s, { type: "answered", request: 99, conversationId: CONV, answer: "x", remaining: 1 })).toBe(s);
    expect(hintReducer(s, { type: "failed", request: 99, message: "x" })).toBe(s);
    expect(hintReducer(s, { type: "reset" })).toBe(s);
  });

  it("残りの回数が分からない（null）ときは数を変えない。最初は null（回数の行を出さない）", () => {
    expect(initialHintState.remaining).toBeNull();
    const s = hintReducer(initialHintState, { type: "remaining", remaining: 12 });
    expect(s.remaining).toBe(12);
    expect(hintReducer(s, { type: "remaining", remaining: null })).toBe(s);
  });

  it("前の相談を読みこむ。もう相談を始めていたら読みこんだものは使わない", () => {
    const messages = [
      { id: "m1", role: "user" as const, body: "q" },
      { id: "m2", role: "assistant" as const, body: "a" },
    ];
    const s = hintReducer(initialHintState, { type: "loaded", conversationId: CONV, messages });
    expect(s.items).toEqual([
      { id: "m1", kind: "user", body: "q" },
      { id: "m2", kind: "assistant", body: "a" },
    ]);
    expect(s.conversationId).toBe(CONV);
    const started = hintReducer(initialHintState, { type: "send", question: "new" });
    expect(hintReducer(started, { type: "loaded", conversationId: CONV, messages })).toBe(started);
  });

  it("新しい相談にすると一覧と会話を消し、残りの回数は残す", () => {
    let s = hintReducer(initialHintState, { type: "send", question: "q" });
    s = hintReducer(s, { type: "answered", request: 1, conversationId: CONV, answer: "a", remaining: 5 });
    s = hintReducer(s, { type: "reset" });
    expect(s.items).toEqual([]);
    expect(s.conversationId).toBeNull();
    expect(s.remaining).toBe(5);
    // 画面の中の id が前とかぶらない
    s = hintReducer(s, { type: "send", question: "q" });
    expect(s.items[0].id).toBe("local-2-q");
  });
});

describe("質問の長さ", () => {
  it("空白だけ・長すぎる・送っているあいだは送れない。絵文字も 1 文字と数える", () => {
    expect(canSend("  \n ", false)).toBe(false);
    expect(canSend("質問", true)).toBe(false);
    expect(canSend("質問", false)).toBe(true);
    expect(canSend("あ".repeat(HINT_QUESTION_MAX), false)).toBe(true);
    expect(canSend("あ".repeat(HINT_QUESTION_MAX + 1), false)).toBe(false);
    expect(questionLength("😀😀")).toBe(2);
  });

  it("今日の回数を使いきった（0）ときは送れない。分からない（null）ときは止めない", () => {
    expect(canSend("質問", false, 0)).toBe(false);
    expect(canSend("質問", false, 1)).toBe(true);
    expect(canSend("質問", false, null)).toBe(true);
  });
});

describe("前の相談の読みこみ（返事の無い質問）", () => {
  it("次の質問の前・最後に AI の答えが無い質問の下に、決まったお知らせを入れる", () => {
    expect(HINT_NO_REPLY).toBe("この質問には、ヒントを出せませんでした");
    const items = loadedItems([
      { id: "m1", role: "user", body: "全部書いて" },
      { id: "m2", role: "user", body: "どこを見ればいい？" },
      { id: "m3", role: "assistant", body: "ヒント" },
      { id: "m4", role: "user", body: "まだ動きません" },
    ]);
    expect(items).toEqual([
      { id: "m1", kind: "user", body: "全部書いて" },
      { id: "m1-no-reply", kind: "notice", body: HINT_NO_REPLY },
      { id: "m2", kind: "user", body: "どこを見ればいい？" },
      { id: "m3", kind: "assistant", body: "ヒント" },
      { id: "m4", kind: "user", body: "まだ動きません" },
      { id: "m4-no-reply", kind: "notice", body: HINT_NO_REPLY },
    ]);
  });

  it("答えのある質問・先頭が AI の答えのときはお知らせを入れない。読みこんでも読み上げない", () => {
    expect(
      loadedItems([
        { id: "a0", role: "assistant", body: "前の答え" },
        { id: "q1", role: "user", body: "q" },
        { id: "a1", role: "assistant", body: "a" },
      ]).map((i) => i.kind),
    ).toEqual(["assistant", "user", "assistant"]);
    const s = hintReducer(initialHintState, {
      type: "loaded",
      conversationId: CONV,
      messages: [{ id: "q1", role: "user", body: "q" }],
    });
    expect(s.items.map((i) => i.kind)).toEqual(["user", "notice"]);
    expect(s.announce).toBe("");
  });
});

describe("日本時間の日が変わったとき", () => {
  it("次の 0:00（日本時間）までのミリ秒", () => {
    // 2026-12-09 23:59:00 JST
    expect(msUntilNextTokyoDay(new Date("2026-12-09T14:59:00.000Z"))).toBe(60_000);
    // 2026-12-10 00:00:00 JST ちょうどなら、次の日まで 24 時間
    expect(msUntilNextTokyoDay(new Date("2026-12-09T15:00:00.000Z"))).toBe(86_400_000);
  });

  it("読み直した回数は、分からない（null）でも前の日の数を消す（昨日の 0 で止めない）", () => {
    const used = hintReducer(initialHintState, { type: "remaining", remaining: 0 });
    expect(hintReducer(used, { type: "newDay", remaining: 30 }).remaining).toBe(30);
    expect(hintReducer(used, { type: "newDay", remaining: null }).remaining).toBeNull();
  });
});

describe("sendHint（送る流れ）", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("書きかけの保存を待ってから、開いているファイルと会話を付けて聞く", async () => {
    const st = store({ ...initialHintState, conversationId: CONV });
    const order: string[] = [];
    const flush = deferred<boolean>();
    const ask = vi.fn(async (input: AskHintInput): Promise<AskHintResult> => {
      order.push("ask");
      return { ok: true, conversationId: CONV, answer: `答え:${input.question}`, remaining: 3 };
    });
    const done = sendHint({
      question: "  なぜ？ \n",
      state: st.get(),
      dispatch: st.dispatch,
      ask,
      flush: () => {
        order.push("flush");
        return flush.promise;
      },
      openPath: "app.js",
    });
    // 送った時点で送るボタンが止まる
    expect(sending(st.get())).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(ask).not.toHaveBeenCalled();
    flush.resolve(true);
    expect(await done).toBe("answered");
    expect(order).toEqual(["flush", "ask"]);
    expect(ask.mock.calls[0][0]).toEqual({ question: "なぜ？", openPath: "app.js", conversationId: CONV });
    expect(sending(st.get())).toBe(false);
    expect(st.get().items.at(-1)).toMatchObject({ kind: "assistant", body: "答え:なぜ？" });
  });

  it("保存が失敗・時間切れでも相談は送る", async () => {
    const ask = vi.fn(async (): Promise<AskHintResult> => ({ ok: true, conversationId: CONV, answer: "a", remaining: 1 }));
    const st = store();
    await sendHint({ question: "q", state: st.get(), dispatch: st.dispatch, ask, flush: () => Promise.reject(new Error("x")), openPath: null });
    expect(ask).toHaveBeenCalledTimes(1);

    const st2 = store();
    const done = sendHint({
      question: "q",
      state: st2.get(),
      dispatch: st2.dispatch,
      ask,
      flush: () => new Promise(() => {}),
      openPath: null,
      flushWaitMs: 1000,
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await done).toBe("answered");
    expect(ask).toHaveBeenCalledTimes(2);
    expect(sending(st2.get())).toBe(false);
  });

  it("AI が失敗したら、送るボタンが戻り、失敗の文を出す（会話と回数は返ったものを使う）", async () => {
    const st = store();
    const r = await sendHint({
      question: "全部書いて",
      state: st.get(),
      dispatch: st.dispatch,
      ask: async () => ({ ok: false, message: CODE_ONLY, remaining: 27, conversationId: CONV }),
      flush: async () => true,
      openPath: null,
    });
    expect(r).toBe("failed");
    expect(sending(st.get())).toBe(false);
    expect(st.get().items.at(-1)).toEqual({ id: "local-1-n", kind: "notice", body: CODE_ONLY });
    expect(st.get().conversationId).toBe(CONV);
    expect(st.get().remaining).toBe(27);
    // 次の相談は同じ会話で送る
    const ask = vi.fn(
      async (input: AskHintInput): Promise<AskHintResult> => ({
        ok: true,
        conversationId: input.conversationId ?? CONV,
        answer: "a",
        remaining: 26,
      }),
    );
    await sendHint({ question: "考え方は？", state: st.get(), dispatch: st.dispatch, ask, flush: async () => true, openPath: null });
    expect(ask.mock.calls[0][0].conversationId).toBe(CONV);
  });

  it("通信が例外を投げても、送るボタンが戻る", async () => {
    const st = store();
    const r = await sendHint({
      question: "q",
      state: st.get(),
      dispatch: st.dispatch,
      ask: () => Promise.reject(new Error("network")),
      flush: async () => true,
      openPath: null,
    });
    expect(r).toBe("failed");
    expect(sending(st.get())).toBe(false);
    expect(st.get().items.at(-1)).toMatchObject({ kind: "notice", body: HINT_SEND_FAILED });
  });

  it("返事が来ないままでも、時間で打ち切って送るボタンを戻す。あとで届いた結果は無視する", async () => {
    const st = store();
    const late = deferred<AskHintResult>();
    let signal: AbortSignal | null = null;
    const done = sendHint({
      question: "q",
      state: st.get(),
      dispatch: st.dispatch,
      ask: (_input, s) => {
        signal = s;
        return late.promise;
      },
      flush: async () => true,
      openPath: null,
      answerWaitMs: 5000,
    });
    await vi.advanceTimersByTimeAsync(4999);
    expect(sending(st.get())).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(await done).toBe("failed");
    // リクエストそのものを取りやめる
    expect(signal!.aborted).toBe(true);
    expect(sending(st.get())).toBe(false);
    expect(st.get().items.at(-1)).toMatchObject({ kind: "notice", body: HINT_CLIENT_TIMEOUT });
    const before = st.get();
    late.resolve({ ok: true, conversationId: CONV, answer: "遅い", remaining: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(st.get()).toBe(before);
  });

  it("空の質問や送っているあいだは何もしない", async () => {
    const ask = vi.fn();
    const st = store();
    expect(await sendHint({ question: "  ", state: st.get(), dispatch: st.dispatch, ask, flush: async () => true, openPath: null })).toBe("skipped");
    const busy = hintReducer(initialHintState, { type: "send", question: "q" });
    expect(await sendHint({ question: "q2", state: busy, dispatch: st.dispatch, ask, flush: async () => true, openPath: null })).toBe("skipped");
    expect(ask).not.toHaveBeenCalled();
    expect(st.actions).toEqual([]);
  });
});

function view(state: HintState, draft = "") {
  return renderToStaticMarkup(
    <HintPanelView state={state} draft={draft} onDraft={() => {}} onSend={() => {}} onReset={() => {}} />,
  );
}

describe("HintPanelView", () => {
  it("最初の説明・送るボタン・残りの文字数を出す。回数が分からなければ回数の行を出さない", () => {
    const html = view(initialHintState);
    expect(html).toContain(HINT_INTRO);
    expect(html).toContain(">送る<");
    expect(html).toContain(`あと ${HINT_QUESTION_MAX} 文字`);
    expect(html).not.toContain("今日あと");
    expect(view({ ...initialHintState, remaining: 7 })).toContain("今日あと 7 回");
  });

  it("外部の AI に送られる注意書きを、やりとりがあってもいつも出し、質問の欄の説明にする", () => {
    expect(HINT_AI_NOTICE).toContain("外部の AI サービス（Groq）");
    const withItems = { ...initialHintState, items: [{ id: "u1", kind: "user" as const, body: "q" }] };
    for (const html of [view(initialHintState), view(withItems)]) {
      expect(html).toMatch(new RegExp(`<p id="([^"]*)-notice" class="[^"]*">${HINT_AI_NOTICE}</p>`));
      expect(html).toMatch(/<textarea[^>]* aria-describedby="([^" ]*)-notice \1-count"/);
    }
  });

  it("今日の回数を使いきったら、送るボタンを止めて上限の文を出す", () => {
    const html = view({ ...initialHintState, remaining: 0 }, "質問");
    expect(html).toMatch(/<button type="submit" disabled=""[^>]*>送る</);
    expect(html).toContain(HINT_DAILY_LIMIT_TEXT);
    expect(HINT_DAILY_LIMIT_TEXT).toBe("今日の相談は30回までです。明日またどうぞ");
    const ok = view({ ...initialHintState, remaining: 1 }, "質問");
    expect(ok).not.toMatch(/<button type="submit" disabled=""/);
    expect(ok).not.toContain(HINT_DAILY_LIMIT_TEXT);
  });

  it("送っているあいだは「考えています…」を出し、送るボタンを止める。終われば戻る", () => {
    const busy = hintReducer(initialHintState, { type: "send", question: "q" });
    const html = view(busy, "次の質問");
    expect(html).toContain(HINT_THINKING);
    expect(html).toMatch(/<button type="submit" disabled=""[^>]*>送っています…</);
    const after = hintReducer(busy, { type: "failed", request: 1, message: CODE_ONLY });
    const html2 = view(after, "次の質問");
    expect(html2).not.toContain(HINT_THINKING);
    expect(html2).toMatch(/<button type="submit" class="[^"]*">送る</);
    expect(html2).toContain(CODE_ONLY);
  });

  it("長すぎる質問は送れず、多い文字数を出す", () => {
    const html = view(initialHintState, "あ".repeat(HINT_QUESTION_MAX + 3));
    expect(html).toContain("3 文字多すぎます");
    expect(html).toMatch(/<button type="submit" disabled=""/);
  });

  it("AI の返事は文字として出す（HTML として解釈しない）。`…` はインラインコード、改行は残す", () => {
    const html = renderToStaticMarkup(<HintAnswerText text={"1行目 `<img onerror=x>` を見ます\n2行目 <b>太字</b>"} />);
    expect(html).toContain('<code class="code-inline">&lt;img onerror=x&gt;</code>');
    expect(html).toContain("&lt;b&gt;太字&lt;/b&gt;");
    expect(html).not.toContain("<b>");
    expect(html).toContain("\n2行目");
    const block = renderToStaticMarkup(<HintAnswerText text={"例:\n```js\nconst a = 1;\n```\nです"} />);
    expect(block).toContain("<pre");
    expect(block).toContain("const a = 1;");
  });
});

describe("postHint（/api/hint に送る）", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubFetch(status: number, body: string) {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(body, { status }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("JSON で POST し、signal を渡し、結果の形をそのまま返す", async () => {
    const ok = { ok: true, conversationId: CONV, answer: "a", remaining: 2 };
    const fetchMock = stubFetch(200, JSON.stringify(ok));
    const controller = new AbortController();
    const input = { question: "q", openPath: "app.js", conversationId: null };
    expect(await postHint(input, controller.signal)).toEqual(ok);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/hint");
    expect(init.method).toBe("POST");
    expect(init.signal).toBe(controller.signal);
    expect(JSON.parse(String(init.body))).toEqual(input);
  });

  it("400・401 の本文（ok: false）もそのまま返す", async () => {
    stubFetch(401, JSON.stringify({ ok: false, message: SESSION_EXPIRED }));
    expect(await postHint({ question: "q", openPath: null, conversationId: null }, new AbortController().signal)).toEqual({
      ok: false,
      message: SESSION_EXPIRED,
    });
  });

  it("本文が結果の形でなければ（HTML・壊れた JSON）「送れませんでした」", async () => {
    for (const body of ["<html>error</html>", JSON.stringify({ ok: true }), "null"]) {
      stubFetch(500, body);
      expect(await postHint({ question: "q", openPath: null, conversationId: null }, new AbortController().signal)).toEqual({
        ok: false,
        message: HINT_SEND_FAILED,
      });
    }
  });
});

describe("覚えた相談を忘れるとき", () => {
  it("見つからないときだけ忘れ、一時的な失敗では覚えたまま", () => {
    expect(shouldForgetConversation(CONVERSATION_NOT_FOUND)).toBe(true);
    expect(shouldForgetConversation(LOAD_FAILED)).toBe(false);
    expect(shouldForgetConversation(SESSION_EXPIRED)).toBe(false);
  });
});

describe("読み上げ", () => {
  it("残りの文字数は入力のたびに読み上げない。超えたときだけ知らせる", () => {
    const html = view(initialHintState, "abc");
    expect(html).toMatch(/<p id="[^"]*-count" class="[^"]*">あと 997 文字<\/p>/);
    expect(view(initialHintState, "あ".repeat(HINT_QUESTION_MAX + 1))).toContain(
      `<p aria-live="polite" class="sr-only">${HINT_QUESTION_MAX} 文字を超えています</p>`,
    );
  });

  it("届いた返事だけを読み上げ、読みこんだ前の相談は読み上げない", () => {
    const loaded = hintReducer(initialHintState, {
      type: "loaded",
      conversationId: CONV,
      messages: [{ id: "m1", role: "assistant", body: "前の返事" }],
    });
    expect(loaded.announce).toBe("");
    expect(view(loaded)).not.toContain('role="log"');
    let s = hintReducer(loaded, { type: "send", question: "q" });
    s = hintReducer(s, { type: "answered", request: 1, conversationId: CONV, answer: "新しい返事", remaining: 1 });
    expect(s.announce).toBe("AI のヒント: 新しい返事");
    s = hintReducer(s, { type: "send", question: "q2" });
    expect(s.announce).toBe("");
    s = hintReducer(s, { type: "failed", request: 2, message: CODE_ONLY });
    expect(s.announce).toBe(CODE_ONLY);
  });
});

describe("企画などの相談（phase 付き）", () => {
  it("会話を覚えるキーを段階ごとに分ける（実装の相談のキーは今のまま）", () => {
    expect(hintConversationKey("u1")).toBe("codeship:hint-conversation:u1");
    expect(hintConversationKey("u1", "plan")).toBe("codeship:hint-conversation:u1:plan");
    expect(hintConversationKey("u1", "requirements")).not.toBe(hintConversationKey("u1", "plan"));
  });

  it("sendHint は phase を付けて聞く（実装の相談では付けない）", async () => {
    const ask = vi.fn(
      async (input: AskHintInput): Promise<AskHintResult> => ({
        ok: true,
        conversationId: input.conversationId ?? CONV,
        answer: "a",
        remaining: 1,
      }),
    );
    const st = store();
    await sendHint({ question: "q", state: st.get(), dispatch: st.dispatch, ask, flush: async () => true, openPath: null, phase: "plan" });
    expect(ask.mock.calls[0][0]).toEqual({ question: "q", openPath: null, conversationId: null, phase: "plan" });
  });

  it("相談用の説明と注意書きを出し、実装の相談の文は出さない", () => {
    const html = renderToStaticMarkup(
      <HintPanelView
        state={initialHintState}
        draft=""
        onDraft={() => {}}
        onSend={() => {}}
        onReset={() => {}}
        copy={PHASE_HINT_COPY}
      />,
    );
    expect(PHASE_HINT_COPY.notice).toContain("外部の AI サービス（Groq）");
    expect(PHASE_HINT_COPY.notice).toContain("保存した最新の文章");
    expect(html).toContain(PHASE_HINT_COPY.intro);
    expect(html).toContain(PHASE_HINT_COPY.notice);
    expect(html).toContain(PHASE_HINT_COPY.empty);
    expect(html).not.toContain(HINT_INTRO);
    expect(html).not.toContain(HINT_AI_NOTICE);
    expect(html).not.toContain("プロジェクトのコード");
  });

  it("企画などの相談の説明に、回数は実装の相談と合わせて1日30回で、レビューでは減らないことを書く", () => {
    const note = "相談の回数は、実装の画面の相談と合わせて1日30回です。AI のレビューでは減りません";
    expect(PHASE_HINT_COPY.intro).toContain(note);
    const html = renderToStaticMarkup(
      <HintPanelView
        state={initialHintState}
        draft=""
        onDraft={() => {}}
        onSend={() => {}}
        onReset={() => {}}
        copy={PHASE_HINT_COPY}
      />,
    );
    expect(html).toContain(note);
    // 実装の画面の説明は変えない
    expect(HINT_COPY.intro).toBe("AI はヒントだけを出します。コードは自分で書きます");
    expect(HINT_COPY.intro).not.toContain("回数");
  });
});
