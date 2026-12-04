"use client";

import { useActionState } from "react";
import type { AcceptType } from "@/lib/invite";
import { acceptInvite, type AcceptInviteState } from "./actions";

const initialState: AcceptInviteState = { message: null };

export function AcceptForm({ tokenHash, type }: { tokenHash: string; type: AcceptType }) {
  const [state, formAction, pending] = useActionState(acceptInvite, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      {state.message && (
        <p role="alert" className="text-ng">
          {state.message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded bg-accent px-4 py-2 font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60"
      >
        {pending ? "確認中…" : type === "recovery" ? "パスワードを再設定する" : "招待を受ける"}
      </button>
    </form>
  );
}
