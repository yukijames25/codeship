/**
 * Supabase の公開設定を読む。モジュールの読み込み時ではなく、クライアントを作るときに呼ぶ
 * （環境変数が無いビルドでも失敗しないように）。
 * NEXT_PUBLIC_* はブラウザ用にビルド時に埋め込まれるので、process.env.XXX と直接書く。
 */
export function readSupabasePublicEnv(): { url: string; publishableKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

export function requireSupabasePublicEnv(): { url: string; publishableKey: string } {
  const env = readSupabasePublicEnv();
  if (!env) {
    throw new Error(
      "Supabase の環境変数が設定されていません（NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY）",
    );
  }
  return env;
}
