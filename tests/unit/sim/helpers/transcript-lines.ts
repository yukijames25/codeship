/** transcript.jsonl の行を作るテスト用の補助（scanTranscript と transcript-checks のテストで共有） */
export function transcriptLines() {
  let n = 0;
  /** messageId を省くと、呼び出しごとに別の発言（message.id）になる */
  function use(name: string, input: Record<string, unknown>, messageId?: string, id?: string): string {
    n += 1;
    return JSON.stringify({
      type: "assistant",
      message: { id: messageId ?? `m-auto-${n}`, content: [{ type: "tool_use", id: id ?? `t${n}`, name, input }] },
    });
  }
  /** id が "t-last" なら、直前の use の呼び出しへの結果 */
  function result(id: string, text: string, isError: boolean): string {
    const toolUseId = id === "t-last" ? `t${n}` : id;
    return JSON.stringify({
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: toolUseId, content: text, ...(isError ? { is_error: true } : {}) }] },
    });
  }
  /** assistant の文 */
  function say(text: string, messageId?: string): string {
    n += 1;
    return JSON.stringify({ type: "assistant", message: { id: messageId ?? `m-auto-${n}`, content: [{ type: "text", text }] } });
  }
  /** 直前の use の id */
  function lastId(): string {
    return `t${n}`;
  }
  return { use, result, say, lastId };
}
