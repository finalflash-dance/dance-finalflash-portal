import { notFound } from "next/navigation";

import { SetupNotice } from "@/components/SetupNotice";
import { getCurrentProfile } from "@/lib/auth/session";
import { hasSupabaseEnv } from "@/lib/env";
import { readOpenInvite } from "@/lib/invites";

import { InvitesClient } from "./InvitesClient";

/**
 * 新メンバーの招待 (SPEC.md §3.2 / v1.67。Figma D6)。3役だけ。
 * 権限不足は 404 (§7)。書き込みの判定は /api/admin/invites と DB の関数にある。
 */
export const dynamic = "force-dynamic";

export default async function InvitesPage() {
  if (!hasSupabaseEnv()) return <SetupNotice />;
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") notFound();
  const result = await readOpenInvite();
  return (
    <InvitesClient
      initialInvite={result.kind === "ok" ? result.invite : null}
      unavailable={result.kind === "unavailable"}
    />
  );
}
