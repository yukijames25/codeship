"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import { confirmTotpEnroll, startTotpEnroll, type MfaFormState, type StartEnrollResult } from "./actions";

const initialState: MfaFormState = { message: null };

export function SetupForm() {
  const [enrollment, setEnrollment] = useState<StartEnrollResult | null>(null);
  const [state, formAction, pending] = useActionState(confirmTotpEnroll, initialState);
  // 開発時の StrictMode で effect が 2 回動いても、登録は 1 回だけはじめる
  const started = useRef(false);

  const start = useCallback(async () => {
    setEnrollment(null);
    try {
      setEnrollment(await startTotpEnroll());
    } catch {
      setEnrollment({ ok: false, message: MFA_MESSAGES.enrollFailed });
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
  }, [start]);

  if (enrollment === null) {
    return <p className="text-fg-muted">{MFA_MESSAGES.loading}</p>;
  }

  if (!enrollment.ok) {
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="text-ng">
          {enrollment.message}
        </p>
        <button type="button" onClick={() => void start()} className="btn">
          {MFA_MESSAGES.retry}
        </button>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <div className="flex flex-col items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL の QR は最適化しない */}
        <img src={enrollment.qrDataUrl} alt="認証アプリで読みとる QR コード" width={192} height={192} className="bg-white p-2" />
        <code className="select-all break-all font-mono text-lg tracking-wider">{enrollment.secretGroups}</code>
        {enrollment.otpauthUri && (
          <div className="flex flex-col items-start gap-1">
            <a href={enrollment.otpauthUri} className="btn">
              {MFA_MESSAGES.addToAppLink}
            </a>
            <p className="text-sm">{MFA_MESSAGES.addToAppHint}</p>
          </div>
        )}
      </div>
      <input type="hidden" name="factorId" value={enrollment.factorId} />
      <div className="flex flex-col gap-2">
        <label htmlFor="code" className="field-label">
          {MFA_MESSAGES.codeLabel}
        </label>
        <input
          id="code"
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          className="field"
        />
      </div>
      {state.message && (
        <p role="alert" className="text-ng">
          {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary">
        {MFA_MESSAGES.setupButton}
      </button>
    </form>
  );
}
