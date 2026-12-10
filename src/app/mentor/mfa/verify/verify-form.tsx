"use client";

import { useActionState } from "react";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import { verifyTotp, type MfaFormState } from "./actions";

const initialState: MfaFormState = { message: null };

export interface VerifyFactorOption {
  id: string;
  name: string;
}

export function VerifyForm({ factors, next }: { factors: VerifyFactorOption[]; next: string }) {
  const [state, formAction, pending] = useActionState(verifyTotp, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <input type="hidden" name="next" value={next} />
      {factors.length > 1 ? (
        <div className="flex flex-col gap-2">
          <label htmlFor="factorId" className="field-label">
            {MFA_MESSAGES.factorLabel}
          </label>
          <select id="factorId" name="factorId" defaultValue={factors[0].id} className="field">
            {factors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <input type="hidden" name="factorId" value={factors[0]?.id ?? ""} />
      )}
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
          autoFocus
          className="field"
        />
      </div>
      {state.message && (
        <p role="alert" className="text-ng">
          {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary">
        {MFA_MESSAGES.verifyButton}
      </button>
    </form>
  );
}
