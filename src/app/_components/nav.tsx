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

const linkClass = "rounded px-2 py-1 hover:bg-surface-line";

export function Nav({ profile }: { profile: Profile }) {
  return (
    <nav aria-label="メインメニュー" className="border-b border-line bg-surface-raised">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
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
          <span className="flex items-center gap-2 border-l border-line pl-4">
            <span className="text-sm text-fg-muted">メンター:</span>
            <Link href="/mentor/invite" className={linkClass}>
              招待
            </Link>
          </span>
        )}
        <span className="ml-auto flex items-center gap-3">
          <span className="text-sm">{profile.displayName}</span>
          <LogoutForm logout={logout} />
        </span>
      </div>
    </nav>
  );
}
