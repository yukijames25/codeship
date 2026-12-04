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
      <li className="px-4 py-3">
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
    <li className="px-4 py-3">
      <details>
        <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1">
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
          onClick={() => setEditing(true)}
          className="btn btn-sm btn-secondary mt-4"
        >
          編集
        </button>
      </details>
    </li>
  );
}
