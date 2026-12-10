export const HINT_LOG_LIMIT = 50;
/** ai_messages を一度に読む上限。新しい順に読み、上限に達したら古い分が欠けている */
export const HINT_MESSAGE_LIMIT = 1000;

export interface HintConversationRow {
  id: string;
  created_at: string;
  /** null なら企画などの相談（またはプロジェクトを消した会話）。読まなかったときは undefined */
  project_id?: string | null;
}

export interface HintMessageRow {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  body: string;
  rejected: boolean;
  created_at: string;
}

export interface HintConversation extends HintConversationRow {
  messages: HintMessageRow[];
}

/** 会話を新しい順（最新 50 件）に、各会話のメッセージを古い順に並べる */
export function groupHintLog(
  conversations: HintConversationRow[],
  messages: HintMessageRow[],
): HintConversation[] {
  const byConv = new Map<string, HintMessageRow[]>();
  for (const m of messages) {
    const list = byConv.get(m.conversation_id);
    if (list) list.push(m);
    else byConv.set(m.conversation_id, [m]);
  }
  return [...conversations]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, HINT_LOG_LIMIT)
    .map((c) => ({
      ...c,
      messages: (byConv.get(c.id) ?? [])
        .slice()
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    }));
}
