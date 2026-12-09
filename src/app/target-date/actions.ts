"use server";

import { revalidatePath } from "next/cache";
import { TARGET_DATE_REASON_MAX } from "@/config/limits";
import { getUserIdOrNull } from "@/lib/auth";
import { todayInTokyo } from "@/lib/dates";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TARGET_DATE_MESSAGES as M, extendErrorMessage, isValidYmd } from "@/lib/target-date";

export type ExtendTargetDateResult = { ok: true; targetEndDate: string } | { ok: false; message: string };

/**
 * 自分の目標の終了日を延ばす（extend_target_date() を呼ぶ）。
 * 失敗しても例外にせず、日本語のメッセージで ok:false を返す。
 */
export async function extendTargetDate(input: { newDate: string; reason: string }): Promise<ExtendTargetDateResult> {
  try {
    const userId = await getUserIdOrNull();
    if (!userId) return { ok: false, message: M.sessionExpired };

    const newDate = typeof input?.newDate === "string" ? input.newDate.trim() : "";
    const reason = typeof input?.reason === "string" ? input.reason.trim() : "";
    if (!newDate) return { ok: false, message: M.dateRequired };
    if (!isValidYmd(newDate)) return { ok: false, message: M.dateInvalid };
    if (newDate < todayInTokyo()) return { ok: false, message: M.past };
    if (!reason) return { ok: false, message: M.reasonRequired };
    // DB の char_length と同じく、コードポイントで数える
    if ([...reason].length > TARGET_DATE_REASON_MAX) return { ok: false, message: M.reasonTooLong };

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc("extend_target_date", { new_date: newDate, reason });
    if (error) {
      console.error("extendTargetDate failed", error.code, error.message);
      return { ok: false, message: extendErrorMessage(error) };
    }
    revalidatePath("/");
    return { ok: true, targetEndDate: newDate };
  } catch (e) {
    console.error("extendTargetDate failed", e);
    return { ok: false, message: M.failed };
  }
}
