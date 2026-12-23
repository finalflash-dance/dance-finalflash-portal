import { notFound } from "next/navigation";

import { SetupNotice } from "@/components/SetupNotice";
import { StaffHub } from "@/components/StaffHub";
import { canUseCoordinator, canUseEvents } from "@/lib/auth/guard";
import { getCurrentProfile } from "@/lib/auth/session";
import { OFF_ROSTER_ROLES } from "@/lib/constants";
import { hasSupabaseEnv } from "@/lib/env";
import { inviteStatusLabel } from "@/lib/invites";
import { hasSchemaV2 } from "@/lib/schema";
import { getOpenRound } from "@/lib/scheduling/live";
import { loadNumberSummaries } from "@/lib/number-summaries";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { parseDate, todayInTokyo } from "@/lib/time";

/**
 * 運営のまとめ (SPEC.md §7 / v1.67。Figma D1)。折衝・3役・オーガナイザーだけ。
 * 権限不足は 404 (§7: 存在を隠す)
 */
export default async function StaffPage() {
  if (!hasSupabaseEnv()) {
    return <SetupNotice />;
  }
  const profile = await getCurrentProfile();
  if (!canUseEvents(profile)) {
    notFound();
  }
  // オーガナイザー (§3.9) にはイベント・締切だけを出し、折衝のカードは出さない
  const showCoordinator = canUseCoordinator(profile);
  const isAdmin = profile!.role === "admin";
  const today = todayInTokyo();
  const [schemaV2, round, members, inviteLabel, numbers] = await Promise.all([
    hasSchemaV2(),
    showCoordinator ? getOpenRound(today, profile!.user_id) : null,
    isAdmin
      ? createAdminClient()
          .from("profiles")
          .select("user_id", { count: "exact", head: true })
          .not("role", "in", OFF_ROSTER_ROLES)
      : null,
    isAdmin ? inviteStatusLabel() : null,
    isAdmin ? createClient().then((client) => loadNumberSummaries(client, profile!.user_id, today)) : null,
  ]);
  // 本番が決まっていないか、本番がまだ先のナンバー (v1.68)
  const activeNumbers = numbers
    ? numbers.numbers.filter((n) => !n.performanceDate || n.performanceDate >= today).length
    : null;

  return (
    <StaffHub
      round={round ? { month: parseDate(round.month).month, stage: "希望を集めています", done: 1 } : null}
      isAdmin={isAdmin}
      showCoordinator={showCoordinator}
      showEvents={schemaV2}
      memberCount={members?.count ?? null}
      inviteLabel={inviteLabel}
      activeNumberCount={activeNumbers}
    />
  );
}
