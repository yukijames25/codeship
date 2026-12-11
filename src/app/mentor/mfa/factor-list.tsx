"use client";

import { useActionState, useState, useTransition } from "react";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import {
  confirmBackupEnroll,
  removeTotpFactor,
  startBackupEnroll,
  type MfaFormState,
  type StartEnrollResult,
} from "./actions";

export interface FactorRow {
  id: string;
  name: string;
  createdAt: string;
}

const initialState: MfaFormState = { message: null };

export function FactorList({ factors }: { factors: FactorRow[] }) {
  const [removeMessage, setRemoveMessage] = useState<string | null>(null);
  const [removing, startRemove] = useTransition();

  function remove(id: string) {
    if (!window.confirm(MFA_MESSAGES.removeConfirm)) return;
    setRemoveMessage(null);
    startRemove(async () => {
      try {
        const res = await removeTotpFactor(id);
        if (!res.ok) setRemoveMessage(res.message);
      } catch {
        setRemoveMessage(MFA_MESSAGES.removeFailed);
      }
    });
  }

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <ul className="flex flex-col gap-3">
          {factors.map((f) => (
            <li key={f.id} className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <dl className="flex flex-col gap-1">
                <div className="flex gap-2">
                  <dt className="text-fg-muted">{MFA_MESSAGES.factorName}</dt>
                  <dd>{f.name}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-fg-muted">{MFA_MESSAGES.factorCreatedAt}</dt>
                  <dd>{f.createdAt}</dd>
                </div>
              </dl>
              <button type="button" className="btn" disabled={removing} onClick={() => remove(f.id)}>
                {removing ? MFA_MESSAGES.removing : MFA_MESSAGES.removeButton}
              </button>
            </li>
          ))}
        </ul>
        {removeMessage && (
          <p role="alert" className="text-ng">
            {removeMessage}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">{MFA_MESSAGES.backupTitle}</h2>
        <p className="text-fg-muted">{MFA_MESSAGES.backupHint}</p>
        <BackupEnroll />
      </section>
    </div>
  );
}

function BackupEnroll() {
  const [enrollment, setEnrollment] = useState<StartEnrollResult | null>(null);
  const [starting, startEnroll] = useTransition();
  const [state, formAction, pending] = useActionState(confirmBackupEnroll, initialState);

  function start() {
    setEnrollment(null);
    startEnroll(async () => {
      try {
        setEnrollment(await startBackupEnroll());
      } catch {
        setEnrollment({ ok: false, message: MFA_MESSAGES.enrollFailed });
      }
    });
  }

  if (enrollment === null) {
    return (
      <div>
        <button type="button" className="btn btn-primary" disabled={starting} onClick={start}>
          {starting ? MFA_MESSAGES.loading : MFA_MESSAGES.backupStart}
        </button>
      </div>
    );
  }

  if (!enrollment.ok) {
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="text-ng">
          {enrollment.message}
        </p>
        <div>
          <button type="button" onClick={start} className="btn">
            {MFA_MESSAGES.retry}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <p className="text-fg-muted">{MFA_MESSAGES.setupLead}</p>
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
        <label htmlFor="backup-code" className="field-label">
          {MFA_MESSAGES.codeLabel}
        </label>
        <input
          id="backup-code"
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
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className="btn btn-primary">
          {MFA_MESSAGES.backupButton}
        </button>
        <button type="button" disabled={pending} className="btn" onClick={() => setEnrollment(null)}>
          {MFA_MESSAGES.cancel}
        </button>
      </div>
    </form>
  );
}
