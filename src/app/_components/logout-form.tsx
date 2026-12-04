"use client";

import { useTransition } from "react";
import { hasUnsavedEdits, settlePendingSaves } from "@/lib/pending-saves";

/** ログアウトの前に、編集中の下書きの保存を待つ最大の時間 */
const SETTLE_TIMEOUT_MS = 5000;
const CONFIRM_MESSAGE = "まだ保存できていない変更があります。ログアウトすると、その変更は消えます。ログアウトしますか？";

/**
 * ログアウトボタン。課題の画面で保存が終わっていなければ、先に保存を待つ。
 * 保存できなかったときは、ログアウトしてよいか確かめる。
 * （JavaScript が動かないときは、form の action でそのままログアウトする）
 */
export function LogoutForm({ logout }: { logout: () => Promise<void> }) {
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      if (hasUnsavedEdits()) {
        const saved = await settlePendingSaves(SETTLE_TIMEOUT_MS);
        if (!saved && !window.confirm(CONFIRM_MESSAGE)) return;
      }
      await logout();
    });
  }

  return (
    <form action={logout} onSubmit={handleSubmit}>
      <button
        type="submit"
        disabled={pending}
        className="rounded border border-line-strong px-3 py-1 text-sm hover:bg-surface-line disabled:opacity-60"
      >
        {pending ? "ログアウト中…" : "ログアウト"}
      </button>
    </form>
  );
}
