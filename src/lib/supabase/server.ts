import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { requireSupabasePublicEnv } from "./env";

/**
 * サーバー（Server Component / Server Action / Route Handler）用の Supabase クライアント。
 * リクエストごとに作り直す。
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  // 先に cookies() を呼ぶ: ビルド時の静的生成ではここで動的レンダリングに切り替わり、
  // 環境変数のチェックまで進まない。
  const cookieStore = await cookies();
  const { url, publishableKey } = requireSupabasePublicEnv();

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Component からは Cookie を書けない。セッションの更新は proxy.ts が行う。
        }
      },
    },
  });
}
