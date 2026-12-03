import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * service role（secret key）で動く管理用クライアント。RLS を通らないので、サーバーでだけ使う。
 * セッションを持たない（Cookie を読み書きしない）。
 */
export function createSupabaseAdminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    throw new Error(
      "Supabase の管理用環境変数が設定されていません（NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY）",
    );
  }
  return createClient(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}
