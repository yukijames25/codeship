import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/auth";

async function logout() {
  "use server";
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}

const linkClass = "rounded px-2 py-1 hover:bg-gray-100 focus-visible:outline-2";

export function Nav({ profile }: { profile: Profile }) {
  return (
    <nav aria-label="メインメニュー" className="border-b border-gray-200 bg-white">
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
          <span className="flex items-center gap-2 border-l border-gray-300 pl-4">
            <span className="text-sm text-gray-600">メンター:</span>
            <Link href="/mentor/invite" className={linkClass}>
              招待
            </Link>
          </span>
        )}
        <span className="ml-auto flex items-center gap-3">
          <span className="text-sm">{profile.displayName}</span>
          <form action={logout}>
            <button type="submit" className="rounded border border-gray-400 px-3 py-1 text-sm hover:bg-gray-100">
              ログアウト
            </button>
          </form>
        </span>
      </div>
    </nav>
  );
}
