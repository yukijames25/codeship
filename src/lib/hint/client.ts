import "server-only";
import { reviewConfig } from "@/lib/review/client";
import { codeCheck } from "./code-check";
import { buildHintMessages, type HintInput, type HintMessage } from "./prompt";

export type HintOutcome =
  | { ok: true; text: string; rejected: string[]; model: string }
  | { ok: false; reason: "no_key" | "rate_limited" | "error" | "code_only"; rejected: string[] };

const TIMEOUT_MS = 30_000;

const REGENERATE =
  "前の答えにはコードが多すぎました。コードの完成形や長いコードは書かないでください。考え方・調べるキーワード・エラー文の読み方・基礎期の関係する課題の案内だけで、短く、もう一度答えてください。コードを見せるなら 1〜2 行の一部だけにします。";

type Call = { kind: "text"; text: string } | { kind: "rate_limited" } | { kind: "error" };

/** ヒントを AI に頼む。コードが多い応答は弾いて 1 回だけ作り直させる。弾いた応答は rejected に入れて返す。 */
export async function requestHint(
  input: HintInput,
  deps: { fetch?: typeof fetch; env?: Record<string, string | undefined> } = {},
): Promise<HintOutcome> {
  const env = deps.env ?? process.env;
  const doFetch = deps.fetch ?? fetch;
  const { url, model, key } = reviewConfig(env);
  if (!key) return { ok: false, reason: "no_key", rejected: [] };

  async function call(messages: HintMessage[]): Promise<Call> {
    try {
      const res = await doFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({ model, messages, temperature: 0.3 }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 429) return { kind: "rate_limited" };
      if (!res.ok) return { kind: "error" };
      const data = (await res.json()) as {
        choices?: { message?: { content?: unknown } }[];
      };
      const text = data.choices?.[0]?.message?.content;
      return typeof text === "string" && text.trim() !== ""
        ? { kind: "text", text: text.trim() }
        : { kind: "error" };
    } catch {
      return { kind: "error" };
    }
  }

  const messages = buildHintMessages(input);
  const rejected: string[] = [];

  const first = await call(messages);
  if (first.kind !== "text") return { ok: false, reason: first.kind, rejected };
  if (codeCheck(first.text, input.files).ok) return { ok: true, text: first.text, rejected, model };
  rejected.push(first.text);

  const second = await call([
    ...messages,
    { role: "assistant", content: first.text },
    { role: "user", content: REGENERATE },
  ]);
  if (second.kind !== "text") return { ok: false, reason: second.kind, rejected };
  if (codeCheck(second.text, input.files).ok) return { ok: true, text: second.text, rejected, model };
  rejected.push(second.text);
  return { ok: false, reason: "code_only", rejected };
}
