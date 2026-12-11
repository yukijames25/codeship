import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/auth";
import { LogoutForm } from "./logout-form";

async function logout() {
  "use server";
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}

const linkClass = "inline-flex min-h-8 pointer-coarse:min-h-11 items-center rounded px-2 hover:bg-surface-line";

/** width はページの幅（page / wide）に合わせて、ナビの左右の端をページの本文とそろえる */
export function Nav({ profile, width = "page" }: { profile: Profile; width?: "page" | "wide" }) {
  return (
    <nav aria-label="メインメニュー" className="border-b border-line bg-surface-raised">
      <div
        className={`mx-auto flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-2 py-2 sm:px-6 ${
          width === "wide" ? "max-w-wide" : "max-w-page"
        }`}
      >
        <Link href="/" className={linkClass}>
          ホーム
        </Link>
        <Link href="/assignments" className={linkClass}>
          課題
        </Link>
        <Link href="/stumbles" className={linkClass}>
          つまずき
        </Link>
        {profile.role === "mentor" && (
          <span className="ml-2 flex items-center gap-1 border-l border-line pl-4">
            <span className="meta">メンター:</span>
            <Link href="/mentor" className={linkClass}>
              進捗
            </Link>
            <Link href="/mentor/invite" className={linkClass}>
              招待
            </Link>
            <Link href="/mentor/examples/shift" className={linkClass}>
              作例
            </Link>
          </span>
        )}
        <span className="ml-auto flex items-center gap-3">
          <span className="meta">{profile.displayName}</span>
          <LogoutForm logout={logout} />
        </span>
      </div>
    </nav>
  );
}
