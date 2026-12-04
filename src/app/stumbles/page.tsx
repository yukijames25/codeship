import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { todayInTokyo } from "@/lib/dates";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Nav } from "../_components/nav";
import { StumbleForm } from "./stumble-form";
import { StumbleItem, type StumbleView } from "./stumble-item";

export const metadata: Metadata = { title: "つまずき記録 | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

interface StumbleRow {
  id: string;
  occurred_on: string;
  title: string;
  what_happened: string;
  what_tried: string;
  external_ai: string;
  resolution: string;
  resolved: boolean;
}

export default async function StumblesPage() {
  const { userId, profile } = await requireUser();
  const supabase = await createSupabaseServerClient();
  // メンターは全員分を読めるので、RLS に頼らず自分の行だけを明示的に絞る
  const { data, error } = await supabase
    .from("stumbles")
    .select("id, occurred_on, title, what_happened, what_tried, external_ai, resolution, resolved")
    .eq("user_id", userId)
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false })
    .returns<StumbleRow[]>();
  if (error) console.error("load stumbles failed", error.code, error.message);

  const stumbles: StumbleView[] = (data ?? []).map((r) => ({
    id: r.id,
    occurredOn: r.occurred_on,
    title: r.title,
    whatHappened: r.what_happened,
    whatTried: r.what_tried,
    externalAi: r.external_ai,
    resolution: r.resolution,
    resolved: r.resolved,
  }));

  return (
    <>
      <Nav profile={profile} />
      <main className="mx-auto w-full max-w-3xl space-y-8 p-4 sm:p-8">
        <h1 className="text-2xl font-bold">つまずき記録</h1>
        <section aria-labelledby="new-stumble">
          <h2 id="new-stumble" className="mb-3 text-lg font-bold">
            新しく記録する
          </h2>
          <StumbleForm
            initial={{
              occurredOn: todayInTokyo(),
              title: "",
              whatHappened: "",
              whatTried: "",
              externalAi: "",
              resolution: "",
              resolved: false,
            }}
          />
        </section>
        <section aria-labelledby="stumble-list">
          <h2 id="stumble-list" className="mb-3 text-lg font-bold">
            これまでの記録
          </h2>
          {error ? (
            <p role="alert" className="text-ng">
              記録を読み込めませんでした。時間をおいてもう一度お試しください
            </p>
          ) : stumbles.length === 0 ? (
            <p className="text-fg-muted">まだ記録がありません。</p>
          ) : (
            <ul className="divide-y divide-line rounded border border-line bg-surface-raised">
              {stumbles.map((s) => (
                <StumbleItem key={s.id} stumble={s} />
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
