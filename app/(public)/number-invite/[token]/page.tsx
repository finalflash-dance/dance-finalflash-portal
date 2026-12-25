import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { InviteInvalid } from "@/components/InviteInvalid";
import { getCurrentProfile } from "@/lib/auth/session";
import { hasSupabaseEnv } from "@/lib/env";
import { loginPath } from "@/lib/login-next";
import { readInvitedNumber } from "@/lib/number-invites";
import { createAdminClient } from "@/lib/supabase/admin";

import { JoinNumber } from "./JoinNumber";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "ナンバーに参加",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const home = { href: "/", label: "ホームへ" };

/**
 * 招待リンクからナンバーに参加する (SPEC.md §6.3 / v1.95)。
 * 開いただけでは何も書かない。入るのは「参加する」を押したときだけ
 * (メッセージアプリの先読みで勝手に参加しないように)
 */
export default async function NumberInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Supabase の無いデモでは、形だけ見られるようにする (参加は API が断る)
  if (!hasSupabaseEnv()) {
    return <JoinNumber token={token} name="秋ナンバー" ownerName="22POPさくら" memberCount={4} />;
  }

  const profile = await getCurrentProfile();
  if (!profile) redirect(loginPath(`/number-invite/${token}`));
  if (profile.role === "viewer") {
    return <InviteInvalid title="参加できません" message="閲覧のみのアカウントではナンバーに参加できません。" action={home} />;
  }

  let invited: Awaited<ReturnType<typeof readInvitedNumber>>;
  try {
    invited = await readInvitedNumber(createAdminClient(), token, profile.user_id);
  } catch {
    invited = { kind: "unavailable" };
  }
  if (invited.kind === "unavailable") {
    return <InviteInvalid title="いまは参加できません" message="少し時間をおいて開き直してください。" action={home} />;
  }
  if (invited.kind === "invalid") {
    return (
      <InviteInvalid
        title="この招待リンクは使えません"
        message="期限が切れたか、止められています。主催に新しいリンクをもらってください。"
        action={home}
      />
    );
  }
  const { number } = invited;
  if (number.isMember) redirect(`/numbers/${number.numberId}`);
  return (
    <JoinNumber token={token} name={number.name} ownerName={number.ownerName} memberCount={number.memberCount} />
  );
}
