"use client";

import { useEffect, useId, useReducer, useRef, useState } from "react";
import type { hintRemaining, loadHintConversation } from "@/app/development/project/hint-actions";
import { InlineCodeText } from "@/app/_components/inline-code-text";
import { HINT_QUESTION_MAX } from "@/config/limits";
import type { AskHintInput, AskHintResult } from "@/lib/hint/ask";
import { todayInTokyo, tokyoDayStartIso } from "@/lib/dates";
import {
  AI_TIMEOUT,
  CONVERSATION_NOT_FOUND,
  DAILY_LIMIT,
  HINT_AI_NOTICE,
  NO_REPLY,
  PHASE_HINT_AI_NOTICE,
  PHASE_HINT_COUNT_NOTE,
  SEND_FAILED,
} from "@/lib/hint/messages";

// 開発期の「相談」の欄。AI にヒントだけを聞く。実装の画面と、企画などのフェーズの画面（phase を付ける）で使う。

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

/** 相談の欄の文（実装の相談と、企画などの相談で入れかえる） */
export interface HintCopy {
  intro: string;
  notice: string;
  /** まだやりとりが無いときの説明 */
  empty: string;
  placeholder: string;
}

export const HINT_COPY: HintCopy = {
  intro: HINT_INTRO,
  notice: HINT_AI_NOTICE,
  empty:
    "つまずいたところや、エラーの文を書いて「送る」を押してください。いま開いているファイルとプロジェクトのコードを見て、考え方や調べることばを返します。",
  placeholder: "例: ボタンを押しても一覧が増えません。どこから調べればいいですか？",
};

/** 企画・要件定義などの画面の相談の文 */
export const PHASE_HINT_COPY: HintCopy = {
  intro: `AI は考えるための問いとヒントだけを出します。文章は自分で書きます。${PHASE_HINT_COUNT_NOTE}`,
  notice: PHASE_HINT_AI_NOTICE,
  empty:
    "迷っているところを書いて「送る」を押してください。保存した最新の文章と AI が見る基準を読んで、考えるための問いや、作るものの絞り方のヒントを返します。",
  placeholder: "例: 作りたいものが多すぎる気がします。どう絞ればいいですか？",
};
export const HINT_THINKING = "考えています…";
export const HINT_SEND_FAILED = SEND_FAILED;
export const HINT_CLIENT_TIMEOUT = AI_TIMEOUT;
export const HINT_DAILY_LIMIT_TEXT = DAILY_LIMIT;
/** 読みこんだ前の相談で、返事（弾いていない AI の答え）が無い質問の下に出すお知らせ */
export const HINT_NO_REPLY = NO_REPLY;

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
  /** 日本時間の日が変わって読み直した回数。分からない（null）なら前の日の数は消す（昨日の 0 で止めない） */
  | { type: "newDay"; remaining: number | null }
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
    case "newDay":
      return { ...state, remaining: action.remaining };
    case "loaded":
      // 読みこむ前に相談を始めていたら、そちらを優先する
      if (state.items.length > 0 || state.pending !== null) return state;
      return {
        ...state,
        conversationId: action.conversationId,
        items: loadedItems(action.messages),
      };
    case "reset":
      if (state.pending !== null) return state;
      return { ...initialHintState, remaining: state.remaining, seq: state.seq };
  }
}

/**
 * 読みこんだ前の相談を一覧の形にする。返事の無い質問（次の質問の前・最後に AI の答えが無いもの）の下には
 * 「ヒントを出せませんでした」を入れる。弾いた応答と失敗の文は保存した会話に出てこないので、
 * そのままだと質問だけが空白で残り、AI に無視されたように見えるため。
 */
export function loadedItems(messages: { id: string; role: "user" | "assistant"; body: string }[]): HintItem[] {
  const items: HintItem[] = [];
  messages.forEach((m, i) => {
    items.push({ id: m.id, kind: m.role, body: m.body });
    const next = messages[i + 1];
    if (m.role === "user" && (next === undefined || next.role === "user")) {
      items.push({ id: `${m.id}-no-reply`, kind: "notice", body: HINT_NO_REPLY });
    }
  });
  return items;
}

/** 質問の文字数（サーバーと同じく、絵文字なども 1 文字と数える） */
export function questionLength(text: string): number {
  return Array.from(text).length;
}

/** 送れる質問か（空白だけ・長すぎるもの・今日の回数を使いきったときは送らない。回数が分からない null なら止めない） */
export function canSend(text: string, sending: boolean, remaining: number | null = null): boolean {
  const trimmed = text.trim();
  return !sending && remaining !== 0 && trimmed !== "" && questionLength(trimmed) <= HINT_QUESTION_MAX;
}

/** 日本時間の次の 0:00 までのミリ秒（日本に夏時間は無いので、今日の 0:00 の 24 時間後） */
export function msUntilNextTokyoDay(now: Date = new Date()): number {
  return Date.parse(tokyoDayStartIso(now)) + 86_400_000 - now.getTime();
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
  phase = null,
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
  /** 企画などの相談のときのフェーズ（実装の相談では付けない） */
  phase?: string | null;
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
    const input: AskHintInput = { question: trimmed, openPath, conversationId, ...(phase ? { phase } : {}) };
    const r = await Promise.race([ask(input, controller.signal), aborted]);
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

/**
 * 会話の id を覚えておくキー（ユーザーごと。企画などの相談はフェーズごと）。再読みこみしても同じ相談を続けられる。
 * 実装の相談の会話を企画の画面で続けないよう、キーを分ける。
 */
export function hintConversationKey(userId: string, phase: string | null = null): string {
  return phase ? `codeship:hint-conversation:${userId}:${phase}` : `codeship:hint-conversation:${userId}`;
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
  copy = HINT_COPY,
}: {
  state: HintState;
  draft: string;
  onDraft: (text: string) => void;
  onSend: () => void;
  onReset: () => void;
  copy?: HintCopy;
}) {
  const inputId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const wasSending = useRef(false);
  const sending = state.pending !== null;
  const limitReached = state.remaining === 0;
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
      <p className="text-sm">{copy.intro}</p>
      <p id={`${inputId}-notice`} className="meta">
        {copy.notice}
      </p>

      <div
        ref={listRef}
        role="region"
        aria-label="相談のやりとり"
        tabIndex={0}
        className="max-h-[28rem] min-h-24 space-y-3 overflow-y-auto rounded border border-line bg-surface p-3"
      >
        {state.items.length === 0 && !sending && (
          <p className="meta text-sm">{copy.empty}</p>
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
            <p className="meta mt-1">返事まで 1 分ほどかかることがあります。このまま書き進めてかまいません。</p>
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
          placeholder={copy.placeholder}
          aria-describedby={`${inputId}-notice ${inputId}-count`}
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
          <button
            type="submit"
            disabled={!canSend(draft, sending, state.remaining)}
            aria-describedby={limitReached ? `${inputId}-limit` : undefined}
            className="btn btn-primary min-h-11 px-6"
          >
            {sending ? "送っています…" : "送る"}
          </button>
        </div>
        {limitReached && !sending && (
          <p id={`${inputId}-limit`} className="text-sm font-bold text-warn">
            {HINT_DAILY_LIMIT_TEXT}
          </p>
        )}
        <p className="meta">Enter で改行します。送るときは「送る」を押してください。</p>
      </form>
    </section>
  );
}

function HintBubble({ item }: { item: HintItem }) {
  if (item.kind === "user") {
    return (
      <div className="ml-6 rounded bg-surface-line px-3 py-2 text-sm">
        <p className="meta mb-1 font-bold">あなた</p>
        <p className="break-words whitespace-pre-wrap">{item.body}</p>
      </div>
    );
  }
  if (item.kind === "assistant") {
    return (
      <div className="mr-6 rounded border border-line bg-surface-raised px-3 py-2 text-sm">
        <p className="mb-1 text-sm font-bold text-accent">AI のヒント</p>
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
  onArrive,
  phase = null,
}: {
  userId: string;
  actions: HintActions;
  /** 企画などのフェーズの画面で使うとき、そのフェーズ。付けると文と会話のキーが相談用になる */
  phase?: string | null;
  /** 相談を送る（ふつうは /api/hint。画面の確認では代わりのものを渡す） */
  ask?: HintAsk;
  /** 書きかけの保存を送り、終わるまで待つ（sync.settle） */
  flush: () => Promise<unknown>;
  /** いま開いているファイル */
  getOpenPath: () => string | null;
  /** 返事かお知らせが届いたとき（スマホで「相談」を開いていなければ、切りかえに印をつけるため） */
  onArrive?: () => void;
}) {
  const [state, dispatch] = useReducer(hintReducer, initialHintState);
  const [draft, setDraft] = useState("");
  /** 続けて 2 回押されても 1 回だけ送る（画面が描き直される前の 2 回目を止める） */
  const sendingRef = useRef(false);
  const storageKey = hintConversationKey(userId, phase);

  /** 残りの回数を読んだ日（日本時間）。日が変わったら読み直す */
  const remainingDayRef = useRef<string | null>(null);

  // 最初に、残りの回数と、前に続けていた相談を読む
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const day = todayInTokyo();
        const remaining = await actions.hintRemaining();
        if (!cancelled) {
          remainingDayRef.current = day;
          dispatch({ type: "remaining", remaining });
        }
      } catch {
        // 分からなければ回数を出さない
      }
      const stored = readStoredConversation(storageKey);
      if (!stored || cancelled) return;
      try {
        const r = await actions.loadHintConversation(stored, phase);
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
  }, [actions, storageKey, phase]);

  // 日本時間の日が変わったら（0 時・開いたままのページに戻ってきたとき）、残りの回数を読み直す。
  // 戻ってくるたびには読まない（Server Action は 1 つずつ送られ、自動保存を待たせるため）
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = async () => {
      const day = todayInTokyo();
      if (remainingDayRef.current === day) return;
      try {
        const remaining = await actions.hintRemaining();
        if (cancelled) return;
        remainingDayRef.current = day;
        dispatch({ type: "newDay", remaining });
      } catch {
        // 読めなければ前の数のまま（次に戻ってきたときにまた読む。送ればサーバーが確かめる）
      }
    };
    const schedule = () => {
      // 0 時ちょうどだとサーバーの時計がまだ前の日のことがあるので、少し遅らせる
      timer = setTimeout(() => {
        void refresh().finally(() => {
          if (!cancelled) schedule();
        });
      }, msUntilNextTokyoDay() + 5_000);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    schedule();
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [actions]);

  // 続けている相談を覚えておく
  useEffect(() => {
    if (state.conversationId) writeStoredConversation(storageKey, state.conversationId);
  }, [state.conversationId, storageKey]);

  async function send() {
    if (sendingRef.current || !canSend(draft, state.pending !== null, state.remaining)) return;
    sendingRef.current = true;
    const question = draft;
    setDraft("");
    try {
      const r = await sendHint({ question, state, dispatch, ask, flush, openPath: getOpenPath(), phase });
      if (r !== "skipped") onArrive?.();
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

  return (
    <HintPanelView
      state={state}
      draft={draft}
      onDraft={setDraft}
      onSend={send}
      onReset={reset}
      copy={phase ? PHASE_HINT_COPY : HINT_COPY}
    />
  );
}
