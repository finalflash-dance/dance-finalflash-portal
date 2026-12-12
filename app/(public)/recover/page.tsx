import type { Metadata } from "next";

import { PasskeyBrowserNotice } from "@/components/PasskeyAction";
import { hashRecoveryToken, readRecoveryLink, RECOVERY_INVALID, RECOVERY_UNAVAILABLE } from "@/lib/auth/recovery-link";
import { hasSupabaseEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatAsTokyoDateTime } from "@/lib/time";

import { RecoveryForm } from "./RecoveryForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "パスキーの再登録",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** パスキーの再登録 (SPEC.md §3.3 / v1.67。Figma A5) */
export default async function RecoverPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  // プレビューのGETでは読み取りだけを行う。Cookie発行とリンク消費はPOSTに限る。
  const { token } = await searchParams;
  const hash = hashRecoveryToken(token);
  let link: Awaited<ReturnType<typeof readRecoveryLink>> = { kind: "invalid" };
  if (hash && hasSupabaseEnv()) {
    try {
      link = await readRecoveryLink(createAdminClient(), hash);
    } catch {
      link = { kind: "unavailable" };
    }
  }
  if (link.kind === "valid" && token) {
    const [date, time] = formatAsTokyoDateTime(link.expiresAt).split(" ");
    const [month, day] = date.split("/");
    return (
      <RecoveryForm
        token={token}
        username={link.username}
        revokeExisting={link.revokeExisting}
        expiresLabel={`${month}月${day}日 ${time}`}
      />
    );
  }
  return (
    <div className="space-y-4 text-center">
      <h1 className="text-[28px] font-bold leading-tight">パスキーの再登録</h1>
      <PasskeyBrowserNotice />
      <p role="alert" className="text-[17px] text-[var(--muted)]">
        {link.kind === "invalid" ? RECOVERY_INVALID : RECOVERY_UNAVAILABLE}
      </p>
    </div>
  );
}
