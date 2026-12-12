import { notFound } from "next/navigation";

import { NumberList } from "@/components/NumberList";
import { SetupNotice } from "@/components/SetupNotice";
import { getCurrentProfile } from "@/lib/auth/session";
import { hasSupabaseEnv } from "@/lib/env";
import { loadNumberSummaries } from "@/lib/number-summaries";
import { createClient } from "@/lib/supabase/server";
import { todayInTokyo } from "@/lib/time";

/**
 * 運営 › 進行中のナンバー (SPEC.md §7 / v1.68)。3役だけ。
 *
 * 参加していないナンバーも含めて、本番が近い順に並べる (RLS 0033 で 3役は全件読める)。
 * 開くとナンバーの画面 (閲覧。編集は主催だけ)。権限不足は 404 (§7)
 */
export default async function StaffNumbersPage() {
  if (!hasSupabaseEnv()) {
    return <SetupNotice />;
  }
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") {
    notFound();
  }
  const supabase = await createClient();
  const { numbers, error } = await loadNumberSummaries(supabase, profile.user_id, todayInTokyo());

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 pb-8 pt-2">
      <h1 className="text-[34px] font-bold leading-tight">進行中のナンバー</h1>
      <NumberList
        numbers={numbers}
        currentUserId={profile.user_id}
        loadError={error}
        mode="all"
      />
    </main>
  );
}
