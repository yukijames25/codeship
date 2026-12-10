import { dateTimeInTokyo } from "@/lib/dates";
import { HINT_LOG_LIMIT, type HintConversation } from "./hint-log";

export const HINT_OLDER_NOTE = `これより古い相談は表示していません（新しい ${HINT_LOG_LIMIT} 件まで）`;
/** プロジェクトに付いていない会話の札（企画などの相談。プロジェクトを消したときも null になる） */
export const HINT_NO_PROJECT_LABEL = "企画などの相談（プロジェクトなし）";

/** 学習者の AI ヒント相談ログをメンターが読む。質問も応答も文字のまま出す（HTML として描かない） */
export function HintLogSection({
  log,
  truncated = false,
  olderConversations = false,
}: {
  log: HintConversation[];
  /** メッセージの読み出しの上限に達し、古いメッセージが欠けている */
  truncated?: boolean;
  /** 新しい 50 件より古い会話がある */
  olderConversations?: boolean;
}) {
  if (log.length === 0) {
    return <p className="text-fg-muted">まだ相談がありません。</p>;
  }
  return (
    <>
      {truncated && (
        <p className="mb-2 text-warn">古い相談の一部は表示していません</p>
      )}
      {olderConversations && <p className="mb-2 text-warn">{HINT_OLDER_NOTE}</p>}
      <ul className="panel divide-y divide-line">
        {log.map((c) => (
          <li key={c.id} className="px-4 py-3">
            <details>
              <summary className="cursor-pointer">
                <time dateTime={c.created_at} className="meta">
                  {dateTimeInTokyo(c.created_at)}
                </time>
                {c.project_id === null && (
                  <span className="ml-2 rounded border border-line px-1.5 text-sm">{HINT_NO_PROJECT_LABEL}</span>
                )}
                {c.messages[0] && (
                  <span className="ml-3 break-words">
                    {Array.from(c.messages[0].body).slice(0, 40).join("")}
                  </span>
                )}
              </summary>
              <ol className="mt-4 space-y-3">
                {c.messages.map((m) => (
                  <li key={m.id} className="space-y-1">
                    <h4 className="meta">
                      {m.role === "user" ? "学習者の質問" : "AI の応答"}
                      {m.rejected && (
                        <span className="ml-2 rounded border border-warn px-1.5 text-sm text-warn">
                          弾いた応答
                        </span>
                      )}
                      {" ・ "}
                      <time dateTime={m.created_at}>
                        {dateTimeInTokyo(m.created_at)}
                      </time>
                    </h4>
                    <pre className="whitespace-pre-wrap break-words rounded border border-line bg-surface-raised p-3 text-sm">
                      {m.body}
                    </pre>
                  </li>
                ))}
              </ol>
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}
