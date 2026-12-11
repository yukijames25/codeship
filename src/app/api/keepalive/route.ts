import { timingSafeEqual } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// Supabase の無料プランは、しばらく（目安 7 日）DB が使われないと一時停止する。休みが続いても止まらないよう、
// Vercel の cron（vercel.json、1 日 1 回）がこの URL を呼び、DB に本当の問い合わせを 1 回だけ送る。
// Vercel は環境変数 CRON_SECRET を「Authorization: Bearer <CRON_SECRET>」として付けて呼ぶ。
// CRON_SECRET が無いときや一致しないときは、DB に触らず 401 を返す（設定し忘れでも外から叩けない）。

// 呼ばれるたびに DB へ問い合わせる必要があるので、キャッシュしない
export const dynamic = "force-dynamic";

type RouteStatus = 200 | 401 | 500;

function json(status: RouteStatus, body: { ok: boolean }): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** 鍵の比べ方で一致した長さが漏れないよう、長さを確かめてから一定時間で比べる */
function sameText(actual: string, expected: string): boolean {
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 1 日 1 回、DB に軽い問い合わせを送って Supabase の一時停止を防ぐ */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || !sameText(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return json(401, { ok: false });
  }
  try {
    const { error } = await createSupabaseAdminClient().from("profiles").select("id").limit(1);
    if (error) {
      // 失敗は Vercel の cron のログに出して気づけるようにする
      console.error("GET /api/keepalive query failed", error.message);
      return json(500, { ok: false });
    }
    return json(200, { ok: true });
  } catch (e) {
    console.error("GET /api/keepalive failed", e);
    return json(500, { ok: false });
  }
}
