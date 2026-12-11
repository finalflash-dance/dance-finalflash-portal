import "server-only";

import { randomBytes } from "node:crypto";

import { appBaseUrl } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 新メンバーの招待URL (SPEC.md §3.2 / v1.67)。サークル生合言葉の代わり。
 * 1本のURLを何人でも使え、期限 (1週間・2週間・1か月) を過ぎるか3役が止めると使えない。
 */
type Admin = ReturnType<typeof createAdminClient>;

export const INVITE_DAYS = [7, 14, 30] as const;
export type InviteDays = (typeof INVITE_DAYS)[number];

export interface OpenInvite {
  token: string;
  url: string;
  expiresAt: string;
  validDays: InviteDays;
  signupCount: number;
}

export function newInviteToken(): string {
  return randomBytes(16).toString("base64url");
}

export function isInviteToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{22}$/.test(token);
}

export function inviteUrl(token: string): string {
  return new URL(`/join/${token}`, appBaseUrl()).href;
}

interface InviteRow {
  token: string;
  expires_at: string;
  valid_days: number;
  signup_count: number;
}

function toOpenInvite(row: InviteRow): OpenInvite {
  return {
    token: row.token,
    url: inviteUrl(row.token),
    expiresAt: row.expires_at,
    validDays: (INVITE_DAYS as readonly number[]).includes(row.valid_days) ? (row.valid_days as InviteDays) : 14,
    signupCount: row.signup_count,
  };
}

/** 受け付けているURL (止めていないもの。期限切れも含む)。表が無い DB では unavailable */
export async function readOpenInvite(
  admin: Admin = createAdminClient(),
): Promise<{ kind: "ok"; invite: OpenInvite | null } | { kind: "unavailable" }> {
  const { data, error } = await admin
    .from("signup_invites")
    .select("token, expires_at, valid_days, signup_count")
    .is("stopped_at", null)
    .maybeSingle<InviteRow>();
  if (error) return { kind: "unavailable" };
  return { kind: "ok", invite: data ? toOpenInvite(data) : null };
}

/** 登録の画面で使う。受付中で期限内のときだけ valid */
export async function readInviteByToken(
  admin: Admin,
  token: string,
): Promise<{ kind: "valid"; expiresAt: string } | { kind: "invalid" } | { kind: "unavailable" }> {
  if (!isInviteToken(token)) return { kind: "invalid" };
  const { data, error } = await admin
    .from("signup_invites")
    .select("expires_at")
    .eq("token", token)
    .is("stopped_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle<{ expires_at: string }>();
  if (error) return { kind: "unavailable" };
  return data ? { kind: "valid", expiresAt: data.expires_at } : { kind: "invalid" };
}

/** 運営のまとめに出す状態 */
export async function inviteStatusLabel(): Promise<string | null> {
  const result = await readOpenInvite();
  if (result.kind !== "ok") return null;
  const invite = result.invite;
  if (!invite || Date.parse(invite.expiresAt) <= Date.now()) return "停止中";
  return "受付中";
}
