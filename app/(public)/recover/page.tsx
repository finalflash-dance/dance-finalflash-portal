import type { Metadata } from "next";

import { PasskeyBrowserNotice } from "@/components/PasskeyAction";
import { hashRecoveryToken, readRecoveryLink, RECOVERY_INVALID, RECOVERY_UNAVAILABLE } from "@/lib/auth/recovery-link";
import { hasSupabaseEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

import { RecoveryForm } from "./RecoveryForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "パスキーの再登録",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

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
  return (
    <div className="space-y-4">
      <h1 className="text-[28px] font-bold leading-tight">パスキーの再登録</h1>
      {link.kind === "valid" && token ? <RecoveryForm token={token} username={link.username} /> : (
        <>
          <PasskeyBrowserNotice />
          <p role="alert" className="text-[15px] text-[var(--danger-fg)]">{link.kind === "invalid" ? RECOVERY_INVALID : RECOVERY_UNAVAILABLE}</p>
        </>
      )}
    </div>
  );
}
