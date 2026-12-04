"use client";

import { useState } from "react";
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
  const { id, ...input } = stumble;

  if (editing) {
    return (
      <li className="p-4">
        <StumbleForm
          stumbleId={id}
          initial={input}
          onDone={() => setEditing(false)}
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  }

  return (
    <li className="p-4">
      <details>
        <summary className="flex cursor-pointer flex-wrap items-center gap-2">
          <time dateTime={stumble.occurredOn} className="text-sm text-fg-muted">
            {stumble.occurredOn.replaceAll("-", "/")}
          </time>
          <span className="font-bold">{stumble.title}</span>
          {!stumble.resolved && (
            <span className="rounded bg-warn px-2 py-0.5 text-sm font-bold text-on-accent">未解決</span>
          )}
        </summary>
        <dl className="mt-3 space-y-3">
          {DETAILS.map(({ key, label }) => (
            <div key={key}>
              <dt className="text-sm font-medium text-fg-muted">{label}</dt>
              <dd className="whitespace-pre-wrap">{stumble[key] || "（なし）"}</dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="mt-3 rounded border border-line-strong px-3 py-1 text-sm font-medium hover:bg-surface-line"
        >
          編集
        </button>
      </details>
    </li>
  );
}
