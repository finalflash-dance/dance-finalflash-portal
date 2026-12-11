import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { InviteInvalid } from "@/components/InviteInvalid";
import { generationChoices } from "@/lib/auth/generations";
import { getCurrentProfile } from "@/lib/auth/session";
import { hasSupabaseEnv } from "@/lib/env";
import { readInviteByToken } from "@/lib/invites";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatAsTokyoDateTime } from "@/lib/time";

import { JoinForm } from "./JoinForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Final Flash に参加",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * 招待URLからの新規登録 (SPEC.md §3.2 / v1.67。Figma A2・A4)。
 * 開いただけでは何も書かない。登録は「パスキーを作って登録」を押したときだけ
 */
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  if (await getCurrentProfile()) redirect("/");
  const { token } = await params;
  // Supabase の無いデモでは、形を見られるように受付中として出す (登録は API が断る)
  let invite: Awaited<ReturnType<typeof readInviteByToken>> = hasSupabaseEnv()
    ? { kind: "invalid" }
    : { kind: "valid", expiresAt: new Date(Date.now() + 14 * 86_400_000).toISOString() };
  if (hasSupabaseEnv()) {
    try {
      invite = await readInviteByToken(createAdminClient(), token);
    } catch {
      invite = { kind: "unavailable" };
    }
  }
  if (invite.kind === "unavailable") {
    return <InviteInvalid title="いまは登録できません" message="少し時間をおいて開き直すか、3役に連絡してください。" />;
  }
  if (invite.kind !== "valid") return <InviteInvalid />;
  return (
    <JoinForm
      token={token}
      until={formatAsTokyoDateTime(invite.expiresAt).split(" ")[0]}
      generationChoices={await generationChoices()}
    />
  );
}
