"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  reviewArtifact,
  saveArtifact,
  type ReviewArtifactResult,
  type SaveArtifactResult,
} from "@/app/development/actions";
import type { PhaseId } from "@/lib/content/phase";
import { clearDraft, draftKey, readDraft, writeDraft } from "@/lib/phase-draft";
import { useDebouncedCallback } from "@/lib/use-debounced-callback";
import { ReviewView, type CriterionTitle } from "./review-view";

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

/** 保存する。保存できたら下書きを消す（保存できなかったときは下書きを残す）。 */
export async function saveAndClearDraft(phase: PhaseId, body: string, key: string): Promise<SaveArtifactResult> {
  const result = await saveArtifact(phase, body);
  if (result.ok) clearDraft(key);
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
type Message = { text: string; tone: "info" | "error" } | null;

export interface PhaseEditorViewProps {
  body: string;
  /** 保存版と違う（保存していない変更がある） */
  dirty: boolean;
  locked: boolean;
  restored: boolean;
  busy: Busy;
  message: Message;
  review: ShownReview | null;
  criteria: CriterionTitle[];
  onChange: (value: string) => void;
  onSave: () => void;
  onReview: () => void;
}

/** 書く欄・ボタン・今回のレビュー（見た目だけ。状態は PhaseEditor が持つ） */
export function PhaseEditorView({
  body,
  dirty,
  locked,
  restored,
  busy,
  message,
  review,
  criteria,
  onChange,
  onSave,
  onReview,
}: PhaseEditorViewProps) {
  return (
    <div className="space-y-4">
      {restored && !locked && (
        <p role="status" className="panel border-l-4 border-l-warn px-4 py-3">
          保存していない下書きがあります
        </p>
      )}
      <div>
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4">
          <label htmlFor="phase-body" className="field-label">
            本文（Markdown）
          </label>
          <span className="meta">
            {chars(body.length)}
            {dirty && !locked && "・保存していない変更があります"}
          </span>
        </div>
        <textarea
          id="phase-body"
          value={body}
          readOnly={locked}
          onChange={(e) => onChange(e.target.value)}
          rows={20}
          spellCheck={false}
          className={`field block w-full min-w-0 whitespace-pre-wrap ${locked ? "text-fg-muted" : ""}`}
        />
      </div>

      {!locked && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary" onClick={onSave} disabled={busy !== null}>
            保存
          </button>
          <button type="button" className="btn btn-secondary" onClick={onReview} disabled={busy !== null}>
            AI にレビューしてもらう
          </button>
        </div>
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

      {review && (
        <section aria-labelledby="review-now-heading" className="space-y-3">
          <h3 id="review-now-heading" className="font-bold">
            今回のレビュー
          </h3>
          {review.status === "ok" ? (
            <ReviewView result={review.result} criteria={criteria} />
          ) : (
            <p className="panel px-4 py-3">{review.message}</p>
          )}
        </section>
      )}
    </div>
  );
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
}

/** フェーズの書く欄（クライアント）。保存していない変更は localStorage に下書きとして残す。 */
export function PhaseEditor({ phase, userId, template, savedBody, locked, reviewMax, criteria }: PhaseEditorProps) {
  const key = draftKey(userId, phase);
  const initial = savedBody ?? template;
  const [body, setBody] = useState(initial);
  const [saved, setSaved] = useState<string | null>(savedBody);
  const [restored, setRestored] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState<Message>(null);
  const [review, setReview] = useState<ShownReview | null>(null);

  // 下書きを読むのは最初の1回だけ（保存のあとサーバーから新しい保存版が届いても読み直さない）
  const initialRef = useRef(initial);
  useEffect(() => {
    if (locked) return;
    const start = initialEditorBody(initialRef.current, readDraft(key));
    if (start.restored) {
      // localStorage はサーバーの描画では読めないので、マウントしてから出す
      setBody(start.body);
      setRestored(true);
    }
  }, [key, locked]);

  const persist = useCallback((value: string) => writeDraft(key, value), [key]);
  const draft = useDebouncedCallback(persist, DRAFT_DELAY_MS);

  const onChange = useCallback(
    (value: string) => {
      if (locked) return;
      setBody(value);
      setMessage(null);
      draft.call(value);
    },
    [draft, locked],
  );

  const onSave = useCallback(async () => {
    if (busy) return;
    // 保存に失敗しても書いた内容が残るよう、先に下書きを書いておく
    draft.flush();
    const sending = body;
    setBusy("save");
    setMessage(null);
    try {
      const result = await saveAndClearDraft(phase, sending, key);
      if (result.ok) {
        setSaved(sending);
        setRestored(false);
        setMessage({ text: "保存しました", tone: "info" });
      } else {
        setMessage({ text: result.message, tone: "error" });
      }
    } catch {
      setMessage({ text: "保存できませんでした。時間をおいてもう一度お試しください", tone: "error" });
    } finally {
      setBusy(null);
    }
  }, [body, busy, draft, key, phase]);

  const onReview = useCallback(async () => {
    if (busy) return;
    setMessage(null);
    // 呼ばずに断るときは「レビュー中…」を出さない
    const blocked = reviewBlockMessage(body, saved, reviewMax);
    if (blocked) {
      setMessage({ text: blocked, tone: "error" });
      return;
    }
    setBusy("review");
    setReview(null);
    try {
      const outcome = await reviewIfReady({ phase, body, savedBody: saved, max: reviewMax });
      if ("review" in outcome) setReview(outcome.review);
      else setMessage({ text: outcome.message, tone: "error" });
    } catch {
      setMessage({ text: "いまは AI のレビューを受けられませんでした。時間をおいてもう一度お試しください", tone: "error" });
    } finally {
      setBusy(null);
    }
  }, [body, busy, phase, reviewMax, saved]);

  return (
    <PhaseEditorView
      body={body}
      dirty={body !== (saved ?? template)}
      locked={locked}
      restored={restored}
      busy={busy}
      message={message}
      review={review}
      criteria={criteria}
      onChange={onChange}
      onSave={onSave}
      onReview={onReview}
    />
  );
}
