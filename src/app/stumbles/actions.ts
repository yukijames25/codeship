"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getUserIdOrNull } from "@/lib/auth";
import { stumbleInputSchema, type StumbleInput } from "@/lib/stumbles";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type StumbleResult = { ok: true } | { ok: false; message: string };

const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
const SAVE_FAILED = "保存できませんでした。時間をおいてもう一度お試しください";
const NOT_FOUND = "記録が見つかりません";

const idSchema = z.uuid();

function toRow(input: StumbleInput) {
  return {
    occurred_on: input.occurredOn,
    title: input.title,
    what_happened: input.whatHappened,
    what_tried: input.whatTried,
    external_ai: input.externalAi,
    resolution: input.resolution,
    resolved: input.resolved,
  };
}

/** つまずきを1件記録する。失敗しても例外にせず ok:false を返す。 */
export async function createStumble(input: StumbleInput): Promise<StumbleResult> {
  try {
    const userId = await getUserIdOrNull();
    if (!userId) return { ok: false, message: SESSION_EXPIRED };

    const parsed = stumbleInputSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "入力内容を確認してください" };
    }

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.from("stumbles").insert({ user_id: userId, ...toRow(parsed.data) });
    if (error) {
      console.error("createStumble failed", error.code, error.message);
      return { ok: false, message: SAVE_FAILED };
    }
    revalidatePath("/stumbles");
    return { ok: true };
  } catch (e) {
    console.error("createStumble failed", e);
    return { ok: false, message: SAVE_FAILED };
  }
}

/** 自分のつまずき記録を更新する。 */
export async function updateStumble(id: string, input: StumbleInput): Promise<StumbleResult> {
  try {
    const userId = await getUserIdOrNull();
    if (!userId) return { ok: false, message: SESSION_EXPIRED };

    if (!idSchema.safeParse(id).success) return { ok: false, message: NOT_FOUND };
    const parsed = stumbleInputSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "入力内容を確認してください" };
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("stumbles")
      .update(toRow(parsed.data))
      .eq("id", id)
      .eq("user_id", userId)
      .select("id");
    if (error) {
      console.error("updateStumble failed", error.code, error.message);
      return { ok: false, message: SAVE_FAILED };
    }
    if (!data || data.length === 0) return { ok: false, message: NOT_FOUND };
    revalidatePath("/stumbles");
    return { ok: true };
  } catch (e) {
    console.error("updateStumble failed", e);
    return { ok: false, message: SAVE_FAILED };
  }
}
