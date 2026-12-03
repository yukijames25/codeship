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
        <p role="alert" className="text-red-700">
          {state.message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60"
      >
        {pending ? "確認中…" : type === "recovery" ? "パスワードを再設定する" : "招待を受ける"}
      </button>
    </form>
  );
}
