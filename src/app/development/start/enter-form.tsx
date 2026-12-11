"use client";

import { useActionState } from "react";
import { enterDevelopment } from "@/app/development/actions";

/** 「開発期へ進む」ボタン。進めたらサーバーがホームへ移す。進めなかったときは文言を出す。 */
export function EnterForm() {
  const [state, formAction, pending] = useActionState(async () => (await enterDevelopment()) ?? null, null);
  return (
    <form action={formAction} className="space-y-3">
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "進んでいます…" : "開発期へ進む"}
      </button>
      {state && !state.ok && (
        <p role="alert" className="text-ng">
          {state.message}
        </p>
      )}
    </form>
  );
}
