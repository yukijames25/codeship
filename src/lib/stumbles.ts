import { z } from "zod";

export interface StumbleInput {
  occurredOn: string;
  title: string;
  whatHappened: string;
  whatTried: string;
  externalAi: string;
  resolution: string;
  resolved: boolean;
}

export const STUMBLE_TITLE_MAX = 100;
export const STUMBLE_FIELD_MAX = 2000;

const DATE_ERROR = "日付の形式が正しくありません";

function isRealDate(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function longText(label: string) {
  return z.string().max(STUMBLE_FIELD_MAX, { error: `${label}は2,000文字までです` });
}

export const stumbleInputSchema: z.ZodType<StumbleInput> = z.object({
  occurredOn: z.string({ error: DATE_ERROR }).refine(isRealDate, { error: DATE_ERROR }),
  title: z
    .string({ error: "題名を入力してください" })
    .trim()
    .min(1, { error: "題名を入力してください" })
    .max(STUMBLE_TITLE_MAX, { error: "題名は100文字までです" }),
  whatHappened: longText("何が起きたか"),
  whatTried: longText("試したこと"),
  externalAi: longText("外部のAIに聞いたこと"),
  resolution: longText("解決方法"),
  resolved: z.boolean(),
});
