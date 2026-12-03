import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabasePublicEnv } from "./env";

/** ブラウザ（Client Component）用の Supabase クライアント。 */
export function createSupabaseBrowserClient(): SupabaseClient {
  const { url, publishableKey } = requireSupabasePublicEnv();
  return createBrowserClient(url, publishableKey);
}
