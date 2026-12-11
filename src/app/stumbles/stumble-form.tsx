"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import type { StumbleInput } from "@/lib/stumbles";
import { createStumble, updateStumble, type StumbleResult } from "./actions";

const NETWORK_ERROR = "保存できませんでした。通信状態を確かめて、もう一度お試しください（書いた内容は残っています）";

interface Props {
  /** 編集するときだけ渡す */
  stumbleId?: string;
  initial: StumbleInput;
  onDone?: () => void;
  onCancel?: () => void;
  /** 表示したときに最初の欄（いつ）へフォーカスを移す。編集を開いたときだけ使う */
  autoFocusFirst?: boolean;
}

/** 外部の AI の使い方の約束（解説「codeship の使い方」と同じ内容） */
export const EXTERNAL_AI_HELP =
  "聞いたことを正直に書きましょう。エラーの意味や考え方を聞くのは OK です。コードを書いてもらうのはやめましょう";

const inputClass = "field";

export function StumbleForm({ stumbleId, initial, onDone, onCancel, autoFocusFirst }: Props) {
  const uid = useId();
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<StumbleInput>(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (autoFocusFirst) firstFieldRef.current?.focus();
  }, [autoFocusFirst]);

  function set<K extends keyof StumbleInput>(key: K, value: StumbleInput[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setDone(null);
    startTransition(async () => {
      let result: StumbleResult;
      try {
        result = stumbleId ? await updateStumble(stumbleId, values) : await createStumble(values);
      } catch {
        // 通信エラーなど。フォームの内容は消さない
        setMessage(NETWORK_ERROR);
        return;
      }
      if (result.ok) {
        if (stumbleId) {
          onDone?.();
        } else {
          setValues({ ...initial });
          setDone("記録しました");
        }
      } else {
        setMessage(result.message);
      }
    });
  }

  const textarea = (key: "whatHappened" | "whatTried" | "externalAi" | "resolution", label: string, help?: string) => (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${uid}-${key}`} className="field-label">
        {label}
      </label>
      {help && (
        <p id={`${uid}-${key}-help`} className="meta text-sm">
          {help}
        </p>
      )}
      <textarea
        id={`${uid}-${key}`}
        rows={3}
        maxLength={2000}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
        aria-describedby={help ? `${uid}-${key}-help` : undefined}
        className={inputClass}
      />
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-date`} className="field-label">
          いつ
        </label>
        <input
          ref={firstFieldRef}
          id={`${uid}-date`}
          type="date"
          required
          value={values.occurredOn}
          onChange={(e) => set("occurredOn", e.target.value)}
          className={`${inputClass} self-start`}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-title`} className="field-label">
          何につまずいた？
        </label>
        <input
          id={`${uid}-title`}
          type="text"
          required
          maxLength={100}
          value={values.title}
          onChange={(e) => set("title", e.target.value)}
          className={inputClass}
        />
      </div>
      {textarea("whatHappened", "何が起きた？")}
      {textarea("whatTried", "何を試した？")}
      {textarea("externalAi", "ChatGPT など外部のAIに聞いたこと（あれば）", EXTERNAL_AI_HELP)}
      {textarea("resolution", "どう解決した？（未解決でもOK）")}
      <label className="field-label flex items-center gap-2">
        <input type="checkbox" className="size-4" checked={values.resolved} onChange={(e) => set("resolved", e.target.checked)} />
        解決した
      </label>
      {message && (
        <p role="alert" className="text-ng">
          {message}
        </p>
      )}
      <p aria-live="polite" className="text-ok empty:-mb-6">
        {done}
      </p>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-primary"
        >
          {pending ? "保存しています…" : stumbleId ? "保存する" : "記録する"}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="btn btn-secondary"
          >
            やめる
          </button>
        )}
      </div>
    </form>
  );
}
