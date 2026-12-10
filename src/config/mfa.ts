/**
 * メンターの二段階認証（認証アプリの 6 けたのコード）の方針。ここ 1 か所だけで決める。
 *
 * - "off": 求めない
 * - "optional": 認証アプリを登録したメンターだけ、ログイン後にコードを求める
 * - "required": すべてのメンターに登録とコードを求める
 *
 * 環境変数での上書きは作らない（本番で気づかないうちに "off" になる道を作らないため）。
 * 変えるときはこの 1 行を変えてデプロイする。DB の migration（is_mentor() に aal2）を
 * 流したあとに "off" / "optional" に戻すときは、migration の先頭にある「戻す SQL」も流す。
 */
export type MentorMfaPolicy = "off" | "optional" | "required";

export const MENTOR_MFA_POLICY: MentorMfaPolicy = "required";
