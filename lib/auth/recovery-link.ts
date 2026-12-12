import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { isMissingRelation } from "@/lib/schema-errors";
import type { createAdminClient } from "@/lib/supabase/admin";

export const RECOVERY_UNAVAILABLE = "現在、再登録リンクを利用できません。";
export const RECOVERY_INVALID = "リンクが無効か、有効期限が切れています。3役に再発行を頼んでください。";
export const RECOVERY_FAILED = "再登録の準備に失敗しました。3役に再発行を頼んでください。";

export function newRecoveryToken() {
  return randomBytes(32).toString("base64url");
}

export function hashRecoveryToken(token: unknown): string | null {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}

interface RecoveryLink {
  user_id: string;
  revoke_existing: boolean;
  expires_at: string;
  profiles: { username: string } | null;
}

export async function readRecoveryLink(admin: ReturnType<typeof createAdminClient>, hash: string) {
  const { data, error } = await admin
    .from("passkey_recovery_links")
    .select("user_id, revoke_existing, expires_at, profiles!passkey_recovery_links_user_id_fkey(username)")
    .eq("token_hash", hash)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle<RecoveryLink>();
  if (error) return { kind: isMissingRelation(error) ? "unavailable" : "error" } as const;
  if (!data?.profiles) return { kind: "invalid" } as const;
  return { kind: "valid", userId: data.user_id, username: data.profiles.username, revokeExisting: data.revoke_existing, expiresAt: data.expires_at } as const;
}

export function recoveryResponse(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
