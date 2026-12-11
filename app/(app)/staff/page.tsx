import { notFound } from "next/navigation";

import { SetupNotice } from "@/components/SetupNotice";
import { StaffHub } from "@/components/StaffHub";
import { canUseCoordinator } from "@/lib/auth/guard";
import { getCurrentProfile } from "@/lib/auth/session";
import { OFF_ROSTER_ROLES } from "@/lib/constants";
import { hasSupabaseEnv } from "@/lib/env";
import { inviteStatusLabel } from "@/lib/invites";
import { hasSchemaV2 } from "@/lib/schema";
import { getOpenRound } from "@/lib/scheduling/live";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseDate, todayInTokyo } from "@/lib/time";

/**
 * 運営のまとめ (SPEC.md §7 / v1.67。Figma D1)。折衝・3役だけ。
 * 権限不足は 404 (§7: 存在を隠す)
 */
export default async function StaffPage() {
  if (!hasSupabaseEnv()) {
    return <SetupNotice />;
  }
  const profile = await getCurrentProfile();
  if (!canUseCoordinator(profile)) {
    notFound();
  }
  const isAdmin = profile!.role === "admin";
  const [schemaV2, round, members, inviteLabel] = await Promise.all([
    hasSchemaV2(),
    getOpenRound(todayInTokyo(), profile!.user_id),
    isAdmin
      ? createAdminClient()
          .from("profiles")
          .select("user_id", { count: "exact", head: true })
          .not("role", "in", OFF_ROSTER_ROLES)
      : null,
    isAdmin ? inviteStatusLabel() : null,
  ]);

  return (
    <StaffHub
      round={round ? { month: parseDate(round.month).month, stage: "希望を集めています", done: 1 } : null}
      isAdmin={isAdmin}
      showEvents={schemaV2}
      memberCount={members?.count ?? null}
      inviteLabel={inviteLabel}
    />
  );
}
