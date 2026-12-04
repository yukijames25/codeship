"use client";

import { useId, useState, useTransition } from "react";
import type { StumbleInput } from "@/lib/stumbles";
import { createStumble, updateStumble, type StumbleResult } from "./actions";

const NETWORK_ERROR = "保存できませんでした。通信状態を確かめて、もう一度お試しください（書いた内容は残っています）";

interface Props {
  /** 編集するときだけ渡す */
  stumbleId?: string;
  initial: StumbleInput;
  onDone?: () => void;
  onCancel?: () => void;
}

const inputClass = "rounded border border-line-strong px-3 py-2";

export function StumbleForm({ stumbleId, initial, onDone, onCancel }: Props) {
  const uid = useId();
  const [values, setValues] = useState<StumbleInput>(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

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

  const textarea = (key: "whatHappened" | "whatTried" | "externalAi" | "resolution", label: string) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${uid}-${key}`} className="font-medium">
        {label}
      </label>
      <textarea
        id={`${uid}-${key}`}
        rows={3}
        maxLength={2000}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
        className={inputClass}
      />
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${uid}-date`} className="font-medium">
          いつ
        </label>
        <input
          id={`${uid}-date`}
          type="date"
          required
          value={values.occurredOn}
          onChange={(e) => set("occurredOn", e.target.value)}
          className={`${inputClass} self-start`}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${uid}-title`} className="font-medium">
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
      {textarea("externalAi", "ChatGPT など外部のAIに聞いたこと（あれば）")}
      {textarea("resolution", "どう解決した？（未解決でもOK）")}
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" checked={values.resolved} onChange={(e) => set("resolved", e.target.checked)} />
        解決した
      </label>
      {message && (
        <p role="alert" className="text-ng">
          {message}
        </p>
      )}
      <p aria-live="polite" className="text-ok">
        {done}
      </p>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded bg-accent px-4 py-2 font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60"
        >
          {pending ? "保存中…" : stumbleId ? "保存する" : "記録する"}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded border border-line-strong px-4 py-2 font-medium hover:bg-surface-line"
          >
            キャンセル
          </button>
        )}
      </div>
    </form>
  );
}
