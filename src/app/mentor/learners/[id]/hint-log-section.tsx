import { dateTimeInTokyo } from "@/lib/dates";
import type { HintConversation } from "./hint-log";

/** 学習者の AI ヒント相談ログをメンターが読む。質問も応答も文字のまま出す（HTML として描かない） */
export function HintLogSection({
  log,
  truncated = false,
}: {
  log: HintConversation[];
  truncated?: boolean;
}) {
  if (log.length === 0) {
    return <p className="text-fg-muted">まだ相談がありません。</p>;
  }
  return (
    <>
      {truncated && (
        <p className="mb-2 text-warn">古い相談の一部は表示していません</p>
      )}
      <ul className="panel divide-y divide-line">
        {log.map((c) => (
          <li key={c.id} className="px-4 py-3">
            <details>
              <summary className="cursor-pointer">
                <time dateTime={c.created_at} className="meta">
                  {dateTimeInTokyo(c.created_at)}
                </time>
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
