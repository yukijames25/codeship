"use client";

import { useEffect, useId, useReducer, useRef, useState } from "react";
import type { hintRemaining, loadHintConversation } from "@/app/development/project/hint-actions";
import { InlineCodeText } from "@/app/_components/inline-code-text";
import { HINT_QUESTION_MAX } from "@/config/limits";
import type { AskHintInput, AskHintResult } from "@/lib/hint/ask";
import { AI_TIMEOUT, CONVERSATION_NOT_FOUND, SEND_FAILED } from "@/lib/hint/messages";

// 開発期の「相談」の欄。AI にヒントだけを聞く。

/**
 * 画面が使う相談のサーバーの処理（page.tsx から Server Actions を渡す。テストでは代わりのものを渡す）。
 * 相談を送るのは Server Action ではなく /api/hint（postHint）。Server Action は 1 つずつ順に送られるので、
 * 長い相談が自動保存などを待たせないようにするため。
 */
export interface HintActions {
  loadHintConversation: typeof loadHintConversation;
  hintRemaining: typeof hintRemaining;
}

/** 相談を 1 つ送る（signal で取りやめられる） */
export type HintAsk = (input: AskHintInput, signal: AbortSignal) => Promise<AskHintResult>;

export const HINT_API_PATH = "/api/hint";
export const HINT_INTRO = "AI はヒントだけを出します。コードは自分で書きます";
export const HINT_THINKING = "考えています…";
export const HINT_SEND_FAILED = SEND_FAILED;
export const HINT_CLIENT_TIMEOUT = AI_TIMEOUT;

/** 送る前に書きかけの保存を待つ時間の上限（待ちきれなくても相談は送る） */
export const HINT_FLUSH_WAIT_MS = 10_000;
/**
 * 返事を待つ時間の上限。サーバーは AI を約 45 秒で打ち切り、/api/hint の制限は 60 秒なので、それより少し長くする。
 * 通信が途切れても「考えています…」のまま止まらないようにするため。過ぎたらリクエストを取りやめる。
 */
export const HINT_ANSWER_WAIT_MS = 75_000;

export type HintItem =
  | { id: string; kind: "user"; body: string }
  | { id: string; kind: "assistant"; body: string }
  /** 失敗の文・code_only の定型文（AI の返事ではない、画面からのお知らせ） */
  | { id: string; kind: "notice"; body: string };

export interface HintState {
  items: HintItem[];
  conversationId: string | null;
  /** 今日あと何回。分からなければ null（回数の行を出さない） */
  remaining: number | null;
  /** 送っている相談の番号。送っていなければ null */
  pending: number | null;
  /** 次に使う番号（画面の中の id と、遅れて届いた結果を見分けるため） */
  seq: number;
  /** 画面読み上げに伝える、いま届いた返事・お知らせ（読みこんだ前の相談は読み上げない） */
  announce: string;
}

export type HintAction =
  | { type: "send"; question: string }
  | { type: "answered"; request: number; conversationId: string; answer: string; remaining: number }
  | { type: "failed"; request: number; message: string; remaining?: number; conversationId?: string }
  | { type: "remaining"; remaining: number | null }
  | { type: "loaded"; conversationId: string; messages: { id: string; role: "user" | "assistant"; body: string }[] }
  | { type: "reset" };

export const initialHintState: HintState = {
  items: [],
  conversationId: null,
  remaining: null,
  pending: null,
  seq: 1,
  announce: "",
};

export function hintReducer(state: HintState, action: HintAction): HintState {
  switch (action.type) {
    case "send": {
      if (state.pending !== null) return state;
      const request = state.seq;
      return {
        ...state,
        items: [...state.items, { id: `local-${request}-q`, kind: "user", body: action.question }],
        pending: request,
        seq: request + 1,
        announce: "",
      };
    }
    case "answered":
      if (action.request !== state.pending) return state;
      return {
        ...state,
        items: [...state.items, { id: `local-${action.request}-a`, kind: "assistant", body: action.answer }],
        conversationId: action.conversationId,
        remaining: action.remaining,
        pending: null,
        announce: `AI のヒント: ${action.answer}`,
      };
    case "failed":
      if (action.request !== state.pending) return state;
      return {
        ...state,
        items: [...state.items, { id: `local-${action.request}-n`, kind: "notice", body: action.message }],
        // 失敗でも会話が返ってきたら、その会話を続けて使う
        conversationId: action.conversationId ?? state.conversationId,
        remaining: typeof action.remaining === "number" ? action.remaining : state.remaining,
        pending: null,
        announce: action.message,
      };
    case "remaining":
      // 分からない（null）ときに、知っている数を消さない
      if (action.remaining === null) return state;
      return { ...state, remaining: action.remaining };
    case "loaded":
      // 読みこむ前に相談を始めていたら、そちらを優先する
      if (state.items.length > 0 || state.pending !== null) return state;
      return {
        ...state,
        conversationId: action.conversationId,
        items: action.messages.map((m) => ({ id: m.id, kind: m.role, body: m.body })),
      };
    case "reset":
      if (state.pending !== null) return state;
      return { ...initialHintState, remaining: state.remaining, seq: state.seq };
  }
}

/** 質問の文字数（サーバーと同じく、絵文字なども 1 文字と数える） */
export function questionLength(text: string): number {
  return Array.from(text).length;
}

/** 送れる質問か（空白だけ・長すぎるものは送らない） */
export function canSend(text: string, sending: boolean): boolean {
  const trimmed = text.trim();
  return !sending && trimmed !== "" && questionLength(trimmed) <= HINT_QUESTION_MAX;
}

/** 結果の形をしているか（ok と message / answer の型だけ見る） */
function isAskHintResult(x: unknown): x is AskHintResult {
  if (!x || typeof x !== "object") return false;
  const r = x as Record<string, unknown>;
  if (r.ok === true) {
    return typeof r.answer === "string" && typeof r.conversationId === "string" && typeof r.remaining === "number";
  }
  return r.ok === false && typeof r.message === "string";
}

/**
 * /api/hint に相談を送る。サーバーの結果（ok: false も含む。401・400 の本文も同じ形）をそのまま返す。
 * 本文が結果の形でなければ「送れませんでした」。通信の失敗・取りやめは例外のまま投げる。
 */
export async function postHint(input: AskHintInput, signal: AbortSignal): Promise<AskHintResult> {
  const res = await fetch(HINT_API_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    signal,
    credentials: "same-origin",
    cache: "no-store",
  });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return isAskHintResult(body) ? body : { ok: false, message: HINT_SEND_FAILED };
}

/** 決まった時間で打ち切る。打ち切ったら fallback を返す */
function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * 相談を 1 つ送る流れ（React を使わないのでテストできる）。
 * 1. 送ったことにする（送るボタンが止まる） 2. 書きかけの保存を待つ（失敗・衝突・時間切れでも先へ進む）
 * 3. AI に聞く（answerWaitMs を過ぎたらリクエストを取りやめる）
 * 4. 結果でもエラーでも、必ず answered か failed を 1 回 dispatch する（送るボタンが戻る）
 */
export async function sendHint({
  question,
  state,
  dispatch,
  ask,
  flush,
  openPath,
  flushWaitMs = HINT_FLUSH_WAIT_MS,
  answerWaitMs = HINT_ANSWER_WAIT_MS,
}: {
  question: string;
  /** 送る直前の状態（会話と、この相談の番号を決める） */
  state: HintState;
  dispatch: (action: HintAction) => void;
  ask: HintAsk;
  /** 書きかけの保存を送り、終わるまで待つ */
  flush: () => Promise<unknown>;
  openPath: string | null;
  flushWaitMs?: number;
  answerWaitMs?: number;
}): Promise<"answered" | "failed" | "skipped"> {
  const trimmed = question.trim();
  if (!canSend(trimmed, state.pending !== null)) return "skipped";
  const request = state.seq;
  const conversationId = state.conversationId;
  dispatch({ type: "send", question: trimmed });
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    try {
      await withTimeout(flush(), flushWaitMs, false);
    } catch {
      // 保存できなくても相談は送る（AI は最後に保存できた中身を見る）
    }
    // 取りやめたら、ask が signal を見ていなくても待つのをやめる
    const aborted = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
    aborted.catch(() => {});
    timer = setTimeout(() => controller.abort(), answerWaitMs);
    const r = await Promise.race([ask({ question: trimmed, openPath, conversationId }, controller.signal), aborted]);
    if (controller.signal.aborted) throw new Error("aborted");
    if (r.ok) {
      dispatch({ type: "answered", request, conversationId: r.conversationId, answer: r.answer, remaining: r.remaining });
      return "answered";
    }
    dispatch({ type: "failed", request, message: r.message, remaining: r.remaining, conversationId: r.conversationId });
  } catch {
    dispatch({ type: "failed", request, message: controller.signal.aborted ? HINT_CLIENT_TIMEOUT : HINT_SEND_FAILED });
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
  return "failed";
}

/** 前の相談を読めなかったとき、覚えた id を忘れるか。「見つからない」（消えた・ほかの人の）ときだけ忘れる */
export function shouldForgetConversation(message: string): boolean {
  return message === CONVERSATION_NOT_FOUND;
}

/** 会話の id を覚えておくキー（ユーザーごと）。再読みこみしても同じ相談を続けられる */
export function hintConversationKey(userId: string): string {
  return `codeship:hint-conversation:${userId}`;
}

function readStoredConversation(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStoredConversation(key: string, id: string | null) {
  try {
    if (id) window.localStorage.setItem(key, id);
    else window.localStorage.removeItem(key);
  } catch {
    // 覚えられなくても相談はできる
  }
}

/** AI の返事。改行はそのまま、`…` はインラインコード、``` で囲んだ部分はコードのかたまりで出す（生の HTML は使わない） */
export function HintAnswerText({ text }: { text: string }) {
  const parts: { code: boolean; text: string }[] = [];
  const re = /```[^\n]*\n([\s\S]*?)```/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ code: false, text: text.slice(last, m.index) });
    parts.push({ code: true, text: m[1].replace(/\n$/, "") });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ code: false, text: text.slice(last) });
  return (
    <>
      {parts.map((p, i) =>
        p.code ? (
          <pre key={i} className="my-1 overflow-x-auto rounded bg-surface px-3 py-2 font-mono text-sm whitespace-pre">
            <code>{p.text}</code>
          </pre>
        ) : (
          <span key={i}>
            <InlineCodeText text={p.text.replace(/^\n+|\n+$/g, "")} />
          </span>
        ),
      )}
    </>
  );
}

/** 相談の見た目（状態は HintPanel が持つ） */
export function HintPanelView({
  state,
  draft,
  onDraft,
  onSend,
  onReset,
}: {
  state: HintState;
  draft: string;
  onDraft: (text: string) => void;
  onSend: () => void;
  onReset: () => void;
}) {
  const inputId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const wasSending = useRef(false);
  const sending = state.pending !== null;
  const left = HINT_QUESTION_MAX - questionLength(draft.trim());
  const last = state.items[state.items.length - 1];

  // 新しい発言が出たら、一覧のいちばん下まで動かす（ページ全体は動かさない）
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.items.length, sending, last?.id]);

  // 送るボタンは送っているあいだ押せなくなり、フォーカスが外れる（ページの先頭に戻る）。
  // 送り始めたらやりとりの一覧へ、終わったら入力欄へ、フォーカスを移す。
  // ほかの場所（エディタなど）へ自分で移っていたら、そのままにする
  useEffect(() => {
    if (sending === wasSending.current) return;
    wasSending.current = sending;
    const active = document.activeElement;
    const lost = active === null || active === document.body || Boolean(sectionRef.current?.contains(active));
    if (!lost) return;
    if (sending) listRef.current?.focus({ preventScroll: true });
    else inputRef.current?.focus({ preventScroll: true });
  }, [sending]);

  return (
    <section ref={sectionRef} aria-labelledby="hint-heading" className="panel min-w-0 space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="hint-heading" className="mr-auto text-lg font-bold">
          AI に相談
        </h2>
        {state.remaining !== null && (
          <p className="meta text-sm whitespace-nowrap">今日あと {state.remaining} 回</p>
        )}
      </div>
      <p className="text-sm">{HINT_INTRO}</p>

      <div
        ref={listRef}
        role="region"
        aria-label="相談のやりとり"
        tabIndex={0}
        className="max-h-[28rem] min-h-24 space-y-3 overflow-y-auto rounded border border-line bg-surface p-3"
      >
        {state.items.length === 0 && !sending && (
          <p className="meta text-sm">
            つまずいたところや、エラーの文を書いて「送る」を押してください。いま開いているファイルとプロジェクトのコードを見て、考え方や調べることばを返します。
          </p>
        )}
        {state.items.map((item) => (
          <HintBubble key={item.id} item={item} />
        ))}
        {sending && (
          <div role="status" className="rounded border border-line bg-surface-raised px-3 py-2 text-sm">
            <p className="font-bold text-fg-muted">
              <span aria-hidden="true" className="mr-2 inline-block animate-pulse">
                ●
              </span>
              {HINT_THINKING}
            </p>
            <p className="meta mt-1 text-xs">返事まで 1 分ほどかかることがあります。このまま書き進めてかまいません。</p>
          </div>
        )}
      </div>
      {/* 届いた返事・お知らせだけを読み上げる（読みこんだ前の相談を、開いたとたんに全部読み上げない） */}
      <p aria-live="polite" className="sr-only">
        {state.announce}
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSend();
        }}
        className="space-y-2"
      >
        <label htmlFor={inputId} className="block text-sm font-bold">
          質問
        </label>
        <textarea
          ref={inputRef}
          id={inputId}
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          rows={4}
          placeholder="例: ボタンを押しても一覧が増えません。どこから調べればいいですか？"
          aria-describedby={`${inputId}-count`}
          className="field block min-h-24 w-full resize-y"
        />
        <div className="flex flex-wrap items-center gap-2">
          {/* 残りの文字数は入力のたびに変わるので読み上げない（入力欄の説明として読める）。超えたときだけ知らせる */}
          <p aria-live="polite" className="sr-only">
            {left < 0 ? `${HINT_QUESTION_MAX} 文字を超えています` : ""}
          </p>
          <p
            id={`${inputId}-count`}
            className={`mr-auto text-sm ${left < 0 ? "font-bold text-ng" : "text-fg-muted"}`}
          >
            {left < 0 ? `${-left} 文字多すぎます（${HINT_QUESTION_MAX} 文字まで）` : `あと ${left} 文字`}
          </p>
          <button
            type="button"
            onClick={onReset}
            disabled={sending || state.items.length === 0}
            className="btn btn-secondary min-h-11"
          >
            新しい相談
          </button>
          <button type="submit" disabled={!canSend(draft, sending)} className="btn btn-primary min-h-11 px-6">
            {sending ? "送っています…" : "送る"}
          </button>
        </div>
        <p className="meta text-xs">Enter で改行します。送るときは「送る」を押してください。</p>
      </form>
    </section>
  );
}

function HintBubble({ item }: { item: HintItem }) {
  if (item.kind === "user") {
    return (
      <div className="ml-6 rounded bg-surface-line px-3 py-2 text-sm">
        <p className="meta mb-1 text-xs font-bold">あなた</p>
        <p className="break-words whitespace-pre-wrap">{item.body}</p>
      </div>
    );
  }
  if (item.kind === "assistant") {
    return (
      <div className="mr-6 rounded border border-line bg-surface-raised px-3 py-2 text-sm">
        <p className="mb-1 text-xs font-bold text-accent">AI のヒント</p>
        <div className="leading-relaxed break-words whitespace-pre-wrap">
          <HintAnswerText text={item.body} />
        </div>
      </div>
    );
  }
  return (
    <div className="mr-6 rounded border border-warn px-3 py-2 text-sm">
      <p className="break-words whitespace-pre-wrap">{item.body}</p>
    </div>
  );
}

/** 相談の欄。会話・残りの回数・送っているかを持つ */
export function HintPanel({
  userId,
  actions,
  ask = postHint,
  flush,
  getOpenPath,
}: {
  userId: string;
  actions: HintActions;
  /** 相談を送る（ふつうは /api/hint。画面の確認では代わりのものを渡す） */
  ask?: HintAsk;
  /** 書きかけの保存を送り、終わるまで待つ（sync.settle） */
  flush: () => Promise<unknown>;
  /** いま開いているファイル */
  getOpenPath: () => string | null;
}) {
  const [state, dispatch] = useReducer(hintReducer, initialHintState);
  const [draft, setDraft] = useState("");
  /** 続けて 2 回押されても 1 回だけ送る（画面が描き直される前の 2 回目を止める） */
  const sendingRef = useRef(false);
  const storageKey = hintConversationKey(userId);

  // 最初に、残りの回数と、前に続けていた相談を読む
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const remaining = await actions.hintRemaining();
        if (!cancelled) dispatch({ type: "remaining", remaining });
      } catch {
        // 分からなければ回数を出さない
      }
      const stored = readStoredConversation(storageKey);
      if (!stored || cancelled) return;
      try {
        const r = await actions.loadHintConversation(stored);
        if (cancelled) return;
        if (r.ok) dispatch({ type: "loaded", conversationId: stored, messages: r.messages });
        // 一時的な失敗（読みこみ・ログイン切れ）では覚えたままにする
        else if (shouldForgetConversation(r.message)) writeStoredConversation(storageKey, null);
      } catch {
        // 読めなければ新しい相談から始める
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [actions, storageKey]);

  // 続けている相談を覚えておく
  useEffect(() => {
    if (state.conversationId) writeStoredConversation(storageKey, state.conversationId);
  }, [state.conversationId, storageKey]);

  async function send() {
    if (sendingRef.current || !canSend(draft, state.pending !== null)) return;
    sendingRef.current = true;
    const question = draft;
    setDraft("");
    try {
      const r = await sendHint({ question, state, dispatch, ask, flush, openPath: getOpenPath() });
      // 送れなかった質問は、入力欄が空なら戻す（もう一度送りやすくする）
      if (r === "failed") setDraft((now) => (now === "" ? question : now));
    } finally {
      sendingRef.current = false;
    }
  }

  function reset() {
    if (state.pending !== null) return;
    writeStoredConversation(storageKey, null);
    dispatch({ type: "reset" });
  }

  return <HintPanelView state={state} draft={draft} onDraft={setDraft} onSend={send} onReset={reset} />;
}
