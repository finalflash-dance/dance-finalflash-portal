import "server-only";

import { appBaseUrl } from "@/lib/env";
import { isInviteToken } from "@/lib/invites";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ナンバーの招待リンク (SPEC.md §6.3 / v1.95)。主催だけが作り、1つのナンバーに1本・7日。
 * 表は service role でしか読めないので、**主催かどうかは呼ぶ側か DB の関数で確かめる**。
 */
type Admin = ReturnType<typeof createAdminClient>;

export interface NumberInvite {
  url: string;
  expiresAt: string;
}

export function numberInviteUrl(token: string): string {
  return new URL(`/number-invite/${token}`, appBaseUrl()).href;
}

/** そのナンバーの今のリンク (期限切れも含む)。表が無い DB (0044 の前) では undefined */
export async function readNumberInvite(
  numberId: string,
  admin: Admin = createAdminClient(),
): Promise<NumberInvite | null | undefined> {
  const { data, error } = await admin
    .from("number_invites")
    .select("token, expires_at")
    .eq("number_id", numberId)
    .maybeSingle<{ token: string; expires_at: string }>();
  if (error) return undefined;
  return data ? { url: numberInviteUrl(data.token), expiresAt: data.expires_at } : null;
}

export interface InvitedNumber {
  numberId: string;
  name: string;
  ownerName: string;
  memberCount: number;
  isMember: boolean;
}

/** 参加の画面に出すもの。使えないリンクなら invalid */
export async function readInvitedNumber(
  admin: Admin,
  token: string,
  userId: string,
): Promise<{ kind: "valid"; number: InvitedNumber } | { kind: "invalid" } | { kind: "unavailable" }> {
  if (!isInviteToken(token)) return { kind: "invalid" };
  const { data: invite, error } = await admin
    .from("number_invites")
    .select("number_id")
    .eq("token", token)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle<{ number_id: string }>();
  if (error) return { kind: "unavailable" };
  if (!invite) return { kind: "invalid" };

  const { data: row, error: numberError } = await admin
    .from("numbers")
    .select("id, name, owner_id, number_members(user_id)")
    .eq("id", invite.number_id)
    .maybeSingle<{ id: string; name: string; owner_id: string; number_members: { user_id: string }[] }>();
  if (numberError) return { kind: "unavailable" };
  if (!row) return { kind: "invalid" };
  const { data: owner } = await admin
    .from("profiles")
    .select("username")
    .eq("user_id", row.owner_id)
    .maybeSingle<{ username: string }>();
  return {
    kind: "valid",
    number: {
      numberId: row.id,
      name: row.name,
      ownerName: owner?.username ?? "",
      memberCount: row.number_members.length,
      isMember: row.number_members.some((member) => member.user_id === userId),
    },
  };
}
