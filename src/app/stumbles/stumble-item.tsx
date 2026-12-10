"use client";

import { useEffect, useRef, useState } from "react";
import type { StumbleInput } from "@/lib/stumbles";
import { StumbleForm } from "./stumble-form";

export interface StumbleView extends StumbleInput {
  id: string;
}

const DETAILS: { key: "whatHappened" | "whatTried" | "externalAi" | "resolution"; label: string }[] = [
  { key: "whatHappened", label: "何が起きた？" },
  { key: "whatTried", label: "何を試した？" },
  { key: "externalAi", label: "ChatGPT など外部のAIに聞いたこと" },
  { key: "resolution", label: "どう解決した？" },
];

export function StumbleItem({ stumble }: { stumble: StumbleView }) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const wasEditing = useRef(false);
  const { id, ...input } = stumble;

  // 編集を閉じたら、行の見出しにフォーカスを戻す（ページの先頭に戻らないように）。
  // 最初の表示では動かさない（行どうしでフォーカスを取り合わないように）
  useEffect(() => {
    if (wasEditing.current && !editing) summaryRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  return (
    <li className="px-4 py-3">
      {editing ? (
        <StumbleForm
          stumbleId={id}
          initial={input}
          autoFocusFirst
          onDone={() => {
            setEditing(false);
            setSaved("保存しました");
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <details className="group" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary
            ref={summaryRef}
            className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1"
          >
            <span aria-hidden="true" className="inline-block text-sm text-accent transition-transform group-open:rotate-90">
              ▶
            </span>
            <time dateTime={stumble.occurredOn} className="meta">
              {stumble.occurredOn.replaceAll("-", "/")}
            </time>
            <span className="font-bold">{stumble.title}</span>
            {!stumble.resolved && (
              <span className="rounded border border-warn px-1.5 text-sm text-warn">未解決</span>
            )}
          </summary>
          <dl className="mt-4 space-y-3">
            {DETAILS.map(({ key, label }) => (
              <div key={key}>
                <dt className="meta">{label}</dt>
                <dd className="whitespace-pre-wrap">{stumble[key] || "（なし）"}</dd>
              </div>
            ))}
          </dl>
          <button
            type="button"
            onClick={() => {
              setSaved(null);
              setEditing(true);
            }}
            className="btn btn-sm btn-secondary mt-4"
          >
            編集
          </button>
        </details>
      )}
      {/* 編集フォームと入れかわっても読み上げられるように、いつも置いておく */}
      <p aria-live="polite" className="text-ok empty:hidden">
        {saved}
      </p>
    </li>
  );
}
