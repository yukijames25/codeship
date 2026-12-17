"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import {
  reviewArtifact,
  saveArtifact,
  type ReviewArtifactResult,
  type SaveArtifactResult,
} from "@/app/development/actions";
import type { PhaseId } from "@/lib/content/phase";
import { clearDraft, draftKey, readDraft, writeDraft } from "@/lib/phase-draft";
import {
  bodyToFields,
  fieldsToBody,
  parseTemplate,
  TemplateShapeError,
  type FormValues,
  type OpenResult,
  type TemplateShape,
} from "@/lib/phases/structured";
import { useDebouncedCallback } from "@/lib/use-debounced-callback";
import { ReviewView, type CriterionTitle } from "./review-view";
import { StructuredForm } from "./structured-form";

const DRAFT_DELAY_MS = 500;
const NOT_SAVED = "先に保存してください";

export type ShownReview = Extract<ReviewArtifactResult, { ok: true }>["review"];

function chars(n: number): string {
  return `${n.toLocaleString("ja-JP")}字`;
}

/** 書く欄の最初の中身。保存版（無ければひな形）と違う下書きがあれば、下書きを出す。 */
export function initialEditorBody(initial: string, draft: string | null): { body: string; restored: boolean } {
  if (draft !== null && draft !== initial) return { body: draft, restored: true };
  return { body: initial, restored: false };
}

/**
 * 保存する。保存できたら、そのとき書く欄にある本文（currentBody）が送った本文と同じなら下書きを消す。
 * 保存の返事を待つ間に書き足していたら、消さずに今の本文を下書きに書く（書き足した分を失わない）。
 * 保存できなかったときは下書きを残す。
 */
export async function saveAndClearDraft(
  phase: PhaseId,
  body: string,
  key: string,
  currentBody: () => string,
): Promise<SaveArtifactResult> {
  const result = await saveArtifact(phase, body);
  if (result.ok) {
    const now = currentBody();
    if (now === body) clearDraft(key);
    else writeDraft(key, now);
  }
  return result;
}

/** レビューを頼めないときの文言（保存していない変更がある・長すぎる）。頼めるなら null。 */
export function reviewBlockMessage(body: string, savedBody: string | null, max: number): string | null {
  if (savedBody === null || body !== savedBody) return NOT_SAVED;
  if (body.length > max) {
    return `いまは ${chars(body.length)}あります。AI のレビューは ${chars(max)}までです。短くして保存してから、もう一度どうぞ`;
  }
  return null;
}

/**
 * レビューを頼む。保存していない変更があるとき・長すぎるときは、サーバーを呼ばずに理由を返す。
 * 返すのはレビュー（ok / unavailable）か、出す文言のどちらか。
 */
export async function reviewIfReady({
  phase,
  body,
  savedBody,
  max,
}: {
  phase: PhaseId;
  body: string;
  savedBody: string | null;
  max: number;
}): Promise<{ review: ShownReview } | { message: string }> {
  const blocked = reviewBlockMessage(body, savedBody, max);
  if (blocked) return { message: blocked };
  const result = await reviewArtifact(phase);
  if (!result.ok) return { message: result.message };
  return { review: result.review };
}

type Busy = "save" | "review" | null;
/** 次のフェーズなどへのリンク（ページ（サーバー）で作って渡す） */
export type NextLink = { href: string; label: string };
type Message = { text: string; tone: "info" | "error" } | null;

/** 保存中にレビューを押したとき（保存が終わってから続けて頼む）のお知らせ */
export const REVIEW_QUEUED = "保存が終わったら、続けて AI のレビューを頼みます";
/**
 * 保存とレビューのボタンの下にいつも出す、レビューの回数（相談とは別に数える。F5）。
 * 「AI に相談」の無い画面（振り返り）では、相談の文を付けない。
 */
export function reviewLimitNote(limit: number, consult = true): string {
  const head = `AI のレビューは、企画〜振り返りを合わせて1日${limit}回までです`;
  return consult ? `${head}。「AI に相談」の回数とは別に数えます` : head;
}

/** 保存できたが、下の「保存した版」にまだ出ていないときのお知らせ（F2） */
export const LIST_PENDING = "下の「保存した版」に出るまで、数秒かかることがあります";
/** レビュー中は一覧の描き直しがレビューのあとになるので、そのことを知らせる（開き直すようには言わない） */
export const LIST_AFTER_REVIEW = "下の「保存した版」に出るのは、レビューが終わってからになることがあります";
/** LIST_SLOW_MS たっても一覧に出ないときのお知らせ（レビュー中は出さない。開き直すと待っているレビューが消えるため） */
export const LIST_SLOW = "下の「保存した版」が変わらないときは、ページを開き直してください";
/** 一覧に出るのをこれだけ待っても出なければ、LIST_SLOW に変える（レビューが終わってから数え直す） */
export const LIST_SLOW_MS = 15_000;
/** 保存中に押したレビューを、保存のあとに書き足していたので頼まなかったとき（保存はできている） */
export const SAVED_BUT_CHANGED = "保存しました。そのあと書き足した分を、先に保存してください";
const SAVE_FAILED = "保存できませんでした。時間をおいてもう一度お試しください";
const REVIEW_FAILED = "いまは AI のレビューを受けられませんでした。時間をおいてもう一度お試しください";

/**
 * 書き方。項目ごと（form）は欄の値を持つ。本文の「正」はいつも EditorState.body で、欄の値は本文を組み立てる材料。
 * まとめて書く（free）は今の textarea。notice は、項目ごとに分けられずにまとめて書く形にしたときのお知らせ。
 */
export type EditorView = { mode: "form"; values: FormValues } | { mode: "free"; notice: string | null };

export const FREE_VIEW: EditorView = { mode: "free", notice: null };

/** 開いたとき、項目ごとに分けられずにまとめて書く形で開いたお知らせ（N1） */
export function openedFreeNotice(reason: string): string {
  return `この文章は、ひな形と形がちがうところがあるので「まとめて書く」形で開きました（${reason}）。書いた文はそのままです`;
}

/** 「項目ごとに書く」を押したが分けられないときのお知らせ（N2） */
export function cannotSplitNotice(reason: string): string {
  return `項目ごとに分けられません（${reason}）。このまま「まとめて書く」形で書けます`;
}

/** ひな形を読む。読めなければ null（まとめて書く形だけになる） */
export function safeParseTemplate(template: string): TemplateShape | null {
  try {
    return parseTemplate(template);
  } catch (e) {
    if (e instanceof TemplateShapeError) return null;
    throw e;
  }
}

/** 開いたとき（"open"）・切りかえたとき（"toggle"）の書き方。分けられなければ free と N1 / N2 の文 */
export function openEditorView(shape: TemplateShape | null, body: string, when: "open" | "toggle"): EditorView {
  if (!shape) return FREE_VIEW;
  const opened = bodyToFields(shape, body);
  return viewFromOpened(opened, when);
}

function viewFromOpened(opened: OpenResult, when: "open" | "toggle"): EditorView {
  if (opened.ok) return { mode: "form", values: opened.values };
  return { mode: "free", notice: when === "open" ? openedFreeNotice(opened.reason) : cannotSplitNotice(opened.reason) };
}

// 保存版（無ければひな形）を分けて組み立てたもの。1 字打つたびに分け直さないよう、最後の 1 つだけ覚える
let baselineCache: { shape: TemplateShape; baseline: string; built: string | null } | null = null;

function builtBaseline(shape: TemplateShape, baseline: string): string | null {
  if (baselineCache && baselineCache.shape === shape && baselineCache.baseline === baseline) return baselineCache.built;
  const opened = bodyToFields(shape, baseline);
  const built = opened.ok ? fieldsToBody(shape, opened.values) : null;
  baselineCache = { shape, baseline, built };
  return built;
}

/**
 * 欄の値から本文を作る。保存版（無ければひな形）を分けた値と同じ組み立てなら、保存版の文字列そのものを返す（D6）。
 * 欄を触って元に戻しただけで「保存していない変更があります」が出ないように。
 */
export function formBody(shape: TemplateShape, values: FormValues, baseline: string): string {
  const next = fieldsToBody(shape, values);
  return next === builtBaseline(shape, baseline) ? baseline : next;
}

/** 書く欄の状態。移り変わりは editorReducer だけで行う。 */
export interface EditorState {
  body: string;
  /** 最新の保存版の本文。まだ保存していなければ null */
  saved: string | null;
  /** 最初の中身（保存版、無ければひな形）。マウント時の下書きと比べる */
  initial: string;
  restored: boolean;
  busy: Busy;
  message: Message;
  review: ShownReview | null;
  /** 書き方（項目ごと／まとめて） */
  view: EditorView;
  /** 保存中にレビューが押され、保存が終わってから頼む（表示用。頼むかは editorHandlers が refs で決める） */
  reviewQueued: boolean;
  /** ページ（サーバー）の「保存した版」に出ている最新の版の id。描き直しが届くたびに listed で書きかえる */
  listedLatestId: string | null;
  /** 保存できたが、まだ一覧（listedLatestId）に出ていない版の id。出ていれば null */
  pendingListId: string | null;
  /** pendingListId が LIST_SLOW_MS たっても一覧に出ない（レビュー中は数えない） */
  listSlow: boolean;
}

export type EditorAction =
  // shape を渡したときは、本文を下書きに置きかえたときだけ view も openEditorView(shape, draft, "open") に置きかえる。
  // 置きかえないと、保存版から作った欄の値が残り、欄を触った途端に組み立て直しで下書きの文が消える（設計書 §7）
  | { type: "restore"; draft: string | null; shape?: TemplateShape | null }
  | { type: "change"; body: string }
  | { type: "formChange"; values: FormValues; body: string }
  | { type: "useFree" }
  | { type: "useForm"; opened: OpenResult }
  | { type: "saveStart" }
  | { type: "reviewQueued" }
  | { type: "saveDone"; sent: string; result: SaveArtifactResult }
  | { type: "saveError" }
  | { type: "reviewBlocked"; message: string }
  | { type: "reviewStart" }
  | { type: "reviewDone"; outcome: { review: ShownReview } | { message: string } }
  | { type: "reviewError" }
  // ページの描き直しで、一覧に出ている最新の版の id が届いた
  | { type: "listed"; id: string | null }
  // scheduleListSlow が、id の版がまだ一覧に出ないと知らせた
  | { type: "listSlow"; id: string };

export function initialEditorState(
  initial: string,
  saved: string | null,
  view: EditorView = FREE_VIEW,
  listedLatestId: string | null = null,
): EditorState {
  return {
    body: initial,
    saved,
    initial,
    restored: false,
    busy: null,
    message: null,
    review: null,
    view,
    reviewQueued: false,
    listedLatestId,
    pendingListId: null,
    listSlow: false,
  };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "restore": {
      const start = initialEditorBody(state.initial, action.draft);
      if (!start.restored) return state;
      const view = action.shape === undefined ? state.view : openEditorView(action.shape, start.body, "open");
      return { ...state, body: start.body, restored: true, view };
    }
    case "change":
      return { ...state, body: action.body, message: null };
    case "formChange":
      return { ...state, body: action.body, view: { mode: "form", values: action.values }, message: null };
    // 切りかえただけでは本文を変えない（D8）
    case "useFree":
      return { ...state, view: FREE_VIEW };
    case "useForm":
      return { ...state, view: viewFromOpened(action.opened, "toggle") };
    case "saveStart":
      if (state.busy) return state;
      return { ...state, busy: "save", message: null };
    case "reviewQueued":
      return { ...state, reviewQueued: true };
    case "saveDone":
      if (!action.result.ok) {
        return { ...state, busy: null, reviewQueued: false, message: { text: action.result.message, tone: "error" } };
      }
      return {
        ...state,
        busy: null,
        reviewQueued: false,
        // 描き直しが先に届いていれば（listedLatestId が同じ id）、もう一覧に出ている
        pendingListId: action.result.id === state.listedLatestId ? null : action.result.id,
        listSlow: false,
        saved: action.sent,
        restored: false,
        message: { text: "保存しました", tone: "info" },
      };
    case "saveError":
      return { ...state, busy: null, reviewQueued: false, message: { text: SAVE_FAILED, tone: "error" } };
    // 頼めるかどうかは editorHandlers の onReview が1回だけ決める。reducer は決まったことを映すだけ
    case "reviewBlocked":
      return { ...state, reviewQueued: false, message: { text: action.message, tone: "error" } };
    // レビュー中は一覧の描き直しがレビューのあとになる。開き直すようには言わず、終わってから数え直す
    case "reviewStart":
      return { ...state, busy: "review", reviewQueued: false, message: null, review: null, listSlow: false };
    case "reviewDone":
      return "review" in action.outcome
        ? { ...state, busy: null, review: action.outcome.review }
        : { ...state, busy: null, message: { text: action.outcome.message, tone: "error" } };
    case "reviewError":
      return { ...state, busy: null, message: { text: REVIEW_FAILED, tone: "error" } };
    case "listed":
      if (action.id === state.listedLatestId) return state;
      if (action.id !== null && action.id === state.pendingListId) {
        return { ...state, listedLatestId: action.id, pendingListId: null, listSlow: false };
      }
      return { ...state, listedLatestId: action.id };
    case "listSlow":
      if (action.id !== state.pendingListId || state.listSlow || state.busy === "review") return state;
      return { ...state, listSlow: true };
  }
}

/**
 * id の版が LIST_SLOW_MS たっても一覧に出なければ listSlow を送る。返す関数で止める（effect の後始末）。
 * レビュー中は呼ばない（PhaseEditor の effect。レビューが終わったら、そこから数え直す）
 */
export function scheduleListSlow(id: string, dispatch: (action: EditorAction) => void): () => void {
  const timer = setTimeout(() => dispatch({ type: "listSlow", id }), LIST_SLOW_MS);
  return () => clearTimeout(timer);
}

/**
 * 「開き直して」の時計を動かすか（PhaseEditor の effect が、pendingListId と レビュー中か が変わるたびに呼ぶ）。
 * レビュー中は動かさない（一覧の描き直しはレビューのあとになり、開き直すと待っているレビューが消える）。
 * レビューが終わったら、そこから LIST_SLOW_MS を数え直す。返す関数で止める
 */
export function startListSlowTimer(
  state: Pick<EditorState, "pendingListId" | "busy">,
  dispatch: (action: EditorAction) => void,
): (() => void) | undefined {
  if (state.pendingListId === null || state.busy === "review") return undefined;
  return scheduleListSlow(state.pendingListId, dispatch);
}

/** 一覧のお知らせ。まだ出ていない → pending、レビュー中 → afterReview、長く出ない → slow */
export type ListNote = "pending" | "afterReview" | "slow" | null;

function listNoteOf(state: EditorState): ListNote {
  if (state.pendingListId === null) return null;
  if (state.busy === "review") return "afterReview";
  return state.listSlow ? "slow" : "pending";
}

const LIST_NOTE_TEXT: Record<Exclude<ListNote, null>, string> = {
  pending: LIST_PENDING,
  afterReview: LIST_AFTER_REVIEW,
  slow: LIST_SLOW,
};

/** 状態から、見た目に渡すもの（ボタンを押せるかは busy で決まる）。 */
export function editorViewState(
  state: EditorState,
  template: string,
): Pick<
  PhaseEditorViewProps,
  "body" | "dirty" | "restored" | "busy" | "message" | "review" | "view" | "reviewQueued" | "listNote"
> {
  return {
    listNote: listNoteOf(state),
    reviewQueued: state.reviewQueued,
    view: state.view,
    body: state.body,
    dirty: state.body !== (state.saved ?? template),
    restored: state.restored,
    busy: state.busy,
    message: state.message,
    review: state.review,
  };
}

export interface PhaseEditorViewProps {
  body: string;
  /** 保存版と違う（保存していない変更がある） */
  dirty: boolean;
  locked: boolean;
  restored: boolean;
  busy: Busy;
  /** 保存が終わったら続けてレビューを頼む（そのことを知らせる） */
  reviewQueued?: boolean;
  /** 保存した版が、下の「保存した版」にまだ出ていない（そのことを知らせる） */
  listNote?: ListNote;
  message: Message;
  review: ShownReview | null;
  criteria: CriterionTitle[];
  /** レビューを受けたあとに出す「次へ」のリンク */
  next: NextLink;
  /** 書き方（項目ごと／まとめて） */
  view: EditorView;
  /** ひな形の形。読めなければ null（まとめて書く形だけ。切りかえを出さない） */
  shape: TemplateShape | null;
  /** AI のレビューの1日の上限（DAILY_REVIEW_LIMIT） */
  reviewDailyLimit: number;
  /** この画面に「AI に相談」がある（振り返りには無い）。回数の文に「相談とは別」を付けるか */
  consult?: boolean;
  onChange: (value: string) => void;
  onFormChange: (values: FormValues) => void;
  onUseForm: () => void;
  onUseFree: () => void;
  onSave: () => void;
  onReview: () => void;
}

export const FORM_MODE_LABEL = "項目ごとに書く";
export const FREE_MODE_LABEL = "まとめて書く（今の形）";
const FORM_HELP = "見出しや記号は自動でつきます。それぞれの欄に、自分の言葉で書いてください";

/**
 * 書き方の切りかえの 2 つのボタン。主ボタン（保存）と見分けるため、どちらも btn-secondary。
 * 選んだ側の下地が滑って動く（pill-switch。data-on は右＝まとめて書くを選んだとき 1）
 */
function ModeSwitch({ form, onUseForm, onUseFree }: { form: boolean; onUseForm: () => void; onUseFree: () => void }) {
  const cls = (on: boolean) => `btn btn-sm btn-secondary ${on ? "font-bold" : "text-fg-muted"}`;
  return (
    <div role="group" aria-label="書き方" data-on={form ? "0" : "1"} className="pill-switch max-w-md">
      <button type="button" aria-pressed={form} className={cls(form)} onClick={form ? undefined : onUseForm}>
        {FORM_MODE_LABEL}
      </button>
      <button type="button" aria-pressed={!form} className={cls(!form)} onClick={form ? onUseFree : undefined}>
        {FREE_MODE_LABEL}
      </button>
    </div>
  );
}

/** レビュー中に「今回のレビュー」の場所へ出す骨組み。読み上げない（aria-hidden。状態は「レビュー中…」の文で伝える） */
export function ReviewSkeleton({ criteria }: { criteria: { id: string; title: string }[] }) {
  return (
    <div aria-hidden="true" data-testid="review-skeleton" className="space-y-3">
      <p className="font-bold text-fg-muted">今回のレビュー</p>
      <ul className="panel divide-y divide-line">
        {criteria.map((c) => (
          <li key={c.id} className="space-y-2 px-4 py-3">
            <p className="font-bold text-fg-muted">{c.title}</p>
            <span className="skeleton-bar w-24" />
            <span className="skeleton-bar w-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 書く欄・ボタン・今回のレビュー（見た目だけ。状態は PhaseEditor が持つ） */
export function PhaseEditorView({
  body,
  dirty,
  locked,
  restored,
  busy,
  reviewQueued = false,
  listNote = null,
  message,
  review,
  criteria,
  next,
  view,
  shape,
  reviewDailyLimit,
  consult = true,
  onChange,
  onFormChange,
  onUseForm,
  onUseFree,
  onSave,
  onReview,
}: PhaseEditorViewProps) {
  // 閉じているとき・ひな形が読めないときは、今の textarea だけ（切りかえを出さない）
  const switchable = !locked && shape !== null;
  const form = switchable && view.mode === "form" ? view : null;
  const notice = switchable && view.mode === "free" ? view.notice : null;
  return (
    <div className="space-y-4">
      {restored && !locked && (
        <p role="status" className="panel border-l-4 border-l-warn px-4 py-3">
          保存していない下書きがあります
        </p>
      )}
      {switchable && (
        <div>
          <ModeSwitch form={form !== null} onUseForm={onUseForm} onUseFree={onUseFree} />
          {/* 切りかえられないときのお知らせ。入れ物はいつも置いておき、文だけを入れる
              （あとから足した role="status" は、読み上げられないことがあるため） */}
          <div role="status">
            {notice && <p className="panel mt-3 border-l-4 border-l-warn px-4 py-3">{notice}</p>}
          </div>
        </div>
      )}
      <div>
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4">
          {form ? (
            <p className="meta">{FORM_HELP}</p>
          ) : (
            <label htmlFor="phase-body" className="field-label">
              本文
            </label>
          )}
          <span className="meta">
            {chars(body.length)}
            {dirty && !locked && "・保存していない変更があります"}
          </span>
        </div>
        {form && shape ? (
          <StructuredForm shape={shape} values={form.values} onChange={onFormChange} />
        ) : (
          <>
            {!locked && (
              <p id="phase-body-hint" className="meta mb-1">
                行の頭の # は見出し、- は箇条書き、| で区切った行は表です。記号は消さずに、その後ろや間に書きます
              </p>
            )}
            <textarea
              id="phase-body"
              value={body}
              readOnly={locked}
              aria-describedby={locked ? undefined : "phase-body-hint"}
              onChange={(e) => onChange(e.target.value)}
              rows={20}
              spellCheck={false}
              className={`field block w-full min-w-0 whitespace-pre-wrap ${locked ? "text-fg-muted" : ""}`}
            />
          </>
        )}
      </div>

      {!locked && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" onClick={onSave} disabled={busy !== null}>
              保存
            </button>
            {/* 保存中も押せる（保存が終わってから続けて頼む）。レビュー中だけ押せない */}
            {/* レビュー中はボタンの中に進みの帯を出す（btn-progress。帯は飾りで、読み上げは下の「レビュー中…」） */}
            <button
              type="button"
              className="btn btn-secondary btn-progress"
              onClick={onReview}
              disabled={busy === "review"}
              data-progress={busy === "review" ? "" : undefined}
            >
              AI にレビューしてもらう
            </button>
          </div>
          <p className="meta">{reviewLimitNote(reviewDailyLimit, consult)}</p>
        </div>
      )}
      {reviewQueued && !locked && (
        <p role="status" className="meta">
          {REVIEW_QUEUED}
        </p>
      )}

      {busy === "review" && (
        <p role="status" className="text-fg-muted">
          レビュー中…（30秒ほどかかることがあります）
        </p>
      )}
      {busy === "save" && (
        <p role="status" className="text-fg-muted">
          保存しています…
        </p>
      )}
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={message.tone === "error" ? "text-ng" : ""}>
          {message.text}
        </p>
      )}
      {/* 保存しました・エラー（message）とは別に持ち、そのあとに出す。レビューを押しても消さない（D6） */}
      {listNote && !locked && (
        <p role="status" className="meta">
          {LIST_NOTE_TEXT[listNote]}
        </p>
      )}

      {/* 最長 60 秒待つので、結果が出たことを読み上げで知らせる（欄はいつも置いておく） */}
      <p aria-live="polite" className="sr-only">
        {review ? "レビューが届きました" : ""}
      </p>
      {/* レビュー中は、結果が来る場所に基準の名前つきの骨組みを出す（届いたら中身に入れかわる） */}
      {busy === "review" && <ReviewSkeleton criteria={criteria} />}
      {review && (
        <section aria-labelledby="review-now-heading" className="handoff-in space-y-3">
          <h3 id="review-now-heading" className="font-bold">
            今回のレビュー
          </h3>
          {review.status === "ok" ? (
            <ReviewView result={review.result} criteria={criteria} />
          ) : (
            <p className="panel px-4 py-3">{review.message}</p>
          )}
          {/* レビューの行ができたので、ok でも unavailable でも次のフェーズは開いている */}
          <p>
            直したいところがあれば、書き直して保存すると、もう一度レビューを受けられます。
            <br />
            <Link href={next.href} className="font-bold text-link underline underline-offset-4">
              {next.label}
            </Link>
          </p>
        </section>
      )}
    </div>
  );
}

type Ref<T> = { current: T };

/** イベントの中で読む最新の値。どれも描画を待たずに書き換える（passive effect の反映を待たない） */
export interface EditorRefs {
  /** 書く欄の本文（onChange ですぐ書き換える） */
  body: Ref<string>;
  /** 最新の保存版の本文（保存できたらすぐ書き換える） */
  saved: Ref<string | null>;
  /** 保存中・レビュー中（二重押しを防ぐ。保存中かレビュー中かも見分ける） */
  busy: Ref<Busy>;
  /** 保存中にレビューが押された（保存が終わってから1回だけ頼む） */
  reviewQueued: Ref<boolean>;
}

/**
 * 保存とレビューのボタンの処理。レビューを頼めるかは refs から onReview で1回だけ決め、
 * 断るなら reviewBlocked、頼むなら reviewStart を送る（reducer と判定が食い違って busy が残らないように）。
 * 保存中にレビューが押されたら reviewQueued を送って待ち、保存できたら続けて onReview を呼ぶ（F1）。
 * 保存できなかったら頼まずに捨てる。待っているあいだに書き足していたら、onReview が「先に保存してください」で断る。
 */
export function editorHandlers({
  phase,
  draftKeyName,
  reviewMax,
  refs,
  dispatch,
  flushDraft,
}: {
  phase: PhaseId;
  draftKeyName: string;
  reviewMax: number;
  refs: EditorRefs;
  dispatch: (action: EditorAction) => void;
  flushDraft: () => void;
}): { onSave: () => Promise<void>; onReview: () => Promise<void> } {
  async function onSave() {
    if (refs.busy.current) return;
    refs.busy.current = "save";
    let saved = false;
    // 保存に失敗しても書いた内容が残るよう、先に下書きを書いておく
    flushDraft();
    const sending = refs.body.current;
    dispatch({ type: "saveStart" });
    try {
      const result = await saveAndClearDraft(phase, sending, draftKeyName, () => refs.body.current);
      if (result.ok) refs.saved.current = sending;
      saved = result.ok;
      dispatch({ type: "saveDone", sent: sending, result });
    } catch {
      dispatch({ type: "saveError" });
    } finally {
      refs.busy.current = null;
    }
    if (refs.reviewQueued.current) {
      refs.reviewQueued.current = false;
      if (!saved) return;
      // 保存を待つあいだに書き足していたら頼まない。「保存しました」が消えて失敗に見えないよう、保存できたことも書く
      if (reviewBlockMessage(refs.body.current, refs.saved.current, reviewMax) === NOT_SAVED) {
        dispatch({ type: "reviewBlocked", message: SAVED_BUT_CHANGED });
        return;
      }
      await onReview();
    }
  }

  async function onReview() {
    // 保存中に押されたら、保存が終わってから1回だけ頼む（何回押しても1回）
    if (refs.busy.current === "save") {
      if (!refs.reviewQueued.current) {
        refs.reviewQueued.current = true;
        dispatch({ type: "reviewQueued" });
      }
      return;
    }
    if (refs.busy.current) return;
    const body = refs.body.current;
    const saved = refs.saved.current;
    // 呼ばずに断るときは「レビュー中…」を出さない
    const blocked = reviewBlockMessage(body, saved, reviewMax);
    if (blocked) {
      dispatch({ type: "reviewBlocked", message: blocked });
      return;
    }
    refs.busy.current = "review";
    dispatch({ type: "reviewStart" });
    try {
      // 同じ body・saved で決めたので、ここで断られることはない
      const outcome = await reviewIfReady({ phase, body, savedBody: saved, max: reviewMax });
      dispatch({ type: "reviewDone", outcome });
    } catch {
      dispatch({ type: "reviewError" });
    } finally {
      refs.busy.current = null;
    }
  }

  return { onSave, onReview };
}

export interface PhaseEditorProps {
  phase: PhaseId;
  userId: string;
  template: string;
  /** 最新の保存版の本文。無ければ null */
  savedBody: string | null;
  /** 前のフェーズのレビューをまだ受けていない（読み取りのみ） */
  locked: boolean;
  /** レビューできる本文の上限（REVIEW_BODY_MAX。クライアントから development.ts を読まないため渡す） */
  reviewMax: number;
  criteria: CriterionTitle[];
  /** レビューを受けたあとに出す「次へ」のリンク（クライアントから development.ts を読まないため渡す） */
  next: NextLink;
  /** 下の「保存した版」に出ている最新の版の id（ページの描き直しで変わる）。無ければ null */
  listedLatestId: string | null;
  /** AI のレビューの1日の上限（DAILY_REVIEW_LIMIT。クライアントから development.ts を読まないため渡す） */
  reviewDailyLimit: number;
}

/** フェーズの書く欄（クライアント）。保存していない変更は localStorage に下書きとして残す。 */
export function PhaseEditor({
  phase,
  userId,
  template,
  savedBody,
  locked,
  reviewMax,
  criteria,
  next,
  listedLatestId,
  reviewDailyLimit,
}: PhaseEditorProps) {
  const key = draftKey(userId, phase);
  const shape = useMemo(() => safeParseTemplate(template), [template]);
  const [state, dispatch] = useReducer(editorReducer, null, () =>
    initialEditorState(
      savedBody ?? template,
      savedBody,
      locked ? FREE_VIEW : openEditorView(shape, savedBody ?? template, "open"),
      listedLatestId,
    ),
  );
  // イベントの中で最新の値を読むための ref。本文は onChange で、保存版は保存できたときに、すぐ書き換える
  // （保存の返事を待つ間の書き足しを見分けるため・保存直後のレビューを正しく判定するため）
  const bodyRef = useRef(state.body);
  const savedRef = useRef(state.saved);
  // 二重押しを防ぐ（state の反映を待たずに分かるように ref で持つ）
  const busyRef = useRef<Busy>(null);
  // 保存中に押されたレビュー（保存が終わってから頼む）
  const reviewQueuedRef = useRef(false);
  // 下書きの復元（reducer の restore）で変わった本文も拾う
  useEffect(() => {
    bodyRef.current = state.body;
  }, [state.body]);

  // 下書きを読むのは最初の1回だけ（localStorage はサーバーの描画では読めないので、マウントしてから）。
  // 書き方は reducer の restore が、復元した本文から決め直す（shape は useMemo で変わらない）
  useEffect(() => {
    if (locked) return;
    dispatch({ type: "restore", draft: readDraft(key), shape });
  }, [key, locked, shape]);

  // 保存のあとのページの描き直しで、一覧の最新の版が変わったら知らせる（F2）
  useEffect(() => {
    dispatch({ type: "listed", id: listedLatestId });
  }, [listedLatestId]);
  // 保存した版が長く一覧に出なければ、開き直すように知らせる（レビュー中は数えない。startListSlowTimer）
  const reviewing = state.busy === "review";
  useEffect(
    () => startListSlowTimer({ pendingListId: state.pendingListId, busy: reviewing ? "review" : null }, dispatch),
    [state.pendingListId, reviewing],
  );

  const persist = useCallback((value: string) => writeDraft(key, value), [key]);
  const draft = useDebouncedCallback(persist, DRAFT_DELAY_MS);

  const onChange = useCallback(
    (value: string) => {
      if (locked) return;
      bodyRef.current = value;
      dispatch({ type: "change", body: value });
      draft.call(value);
    },
    [draft, locked],
  );

  // 項目ごとの欄を変えたら、本文を組み立て直して、まとめて書くときと同じ道（下書き・変更の印）を通す
  const onFormChange = useCallback(
    (values: FormValues) => {
      if (locked || !shape) return;
      const body = formBody(shape, values, savedRef.current ?? template);
      bodyRef.current = body;
      dispatch({ type: "formChange", values, body });
      draft.call(body);
    },
    [draft, locked, shape, template],
  );
  const onUseFree = useCallback(() => dispatch({ type: "useFree" }), []);
  const onUseForm = useCallback(() => {
    if (!shape) return;
    dispatch({ type: "useForm", opened: bodyToFields(shape, bodyRef.current) });
  }, [shape]);

  // ref は押したとき（イベントの中）にだけ渡す。描画中には読まない
  const handlers = useCallback(
    () =>
      editorHandlers({
        phase,
        draftKeyName: key,
        reviewMax,
        refs: { body: bodyRef, saved: savedRef, busy: busyRef, reviewQueued: reviewQueuedRef },
        dispatch,
        flushDraft: () => draft.flush(),
      }),
    [draft, key, phase, reviewMax],
  );
  const onSave = useCallback(() => void handlers().onSave(), [handlers]);
  const onReview = useCallback(() => void handlers().onReview(), [handlers]);

  return (
    <PhaseEditorView
      {...editorViewState(state, template)}
      locked={locked}
      criteria={criteria}
      next={next}
      shape={shape}
      reviewDailyLimit={reviewDailyLimit}
      // 振り返りには「AI に相談」が無い（page.tsx の PhaseHint は振り返りで出さない）
      consult={phase !== "retro"}
      onChange={onChange}
      onFormChange={onFormChange}
      onUseForm={onUseForm}
      onUseFree={onUseFree}
      onSave={onSave}
      onReview={onReview}
    />
  );
}
