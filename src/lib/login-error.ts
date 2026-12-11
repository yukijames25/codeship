export const WRONG_CREDENTIALS = "メールアドレスかパスワードが違います";
export const CANNOT_REACH_SERVER = "いまサーバーにつながりません。少し待ってもだめなら、メンターに連絡してください";

/**
 * signInWithPassword のエラーを、学習者に見せる文にする。
 * 「メールアドレスかパスワードが違う」と言えるのは invalid_credentials（code が無いときは status 400）のときだけ。
 * それ以外（通信失敗・5xx・429・Supabase の一時停止など）はすべて「つながらない」扱いにする。
 */
export function loginErrorMessage(error: { code?: string; status?: number }): string {
  if (error.code !== undefined) return error.code === "invalid_credentials" ? WRONG_CREDENTIALS : CANNOT_REACH_SERVER;
  return error.status === 400 ? WRONG_CREDENTIALS : CANNOT_REACH_SERVER;
}
