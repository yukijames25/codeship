"use client";

import { useState, useTransition } from "react";
import { checkAi, type AiCheckResult } from "./actions";

const NETWORK_ERROR = "確かめられませんでした。通信状態を確かめて、もう一度お試しください";

/** ボタンを押したときだけ AI の接続を確かめる（ページを開いただけでは呼ばない） */
export function AiCheckForm() {
  const [result, setResult] = useState<AiCheckResult | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await checkAi());
      } catch {
        setResult({ ok: false, message: NETWORK_ERROR });
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <button type="submit" className="btn btn-primary" disabled={pending}>
        AI の接続を確かめる
      </button>
      {pending && (
        <p role="status" className="text-fg-muted">
          確かめています…
        </p>
      )}
      {result && (
        <p role={result.ok ? "status" : "alert"} className={result.ok ? "whitespace-pre-line" : "whitespace-pre-line text-ng"}>
          {result.message}
        </p>
      )}
    </form>
  );
}
