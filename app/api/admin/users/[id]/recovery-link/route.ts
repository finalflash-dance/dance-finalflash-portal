import { isAuthJsonRequest } from "@/lib/auth/json-request";
import { z } from "zod";

import { requireRole } from "@/lib/auth/guard";
import { hashRecoveryToken, newRecoveryToken, recoveryResponse, RECOVERY_UNAVAILABLE } from "@/lib/auth/recovery-link";
import { appBaseUrl } from "@/lib/env";
import { QR_MAX_BYTES } from "@/lib/qr";
import { isMissingRelation } from "@/lib/schema-errors";
import { createAdminClient } from "@/lib/supabase/admin";

const idSchema = z.uuid();
const optionsSchema = z.object({ revokeExisting: z.boolean().default(true) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isAuthJsonRequest(request)) {
    return Response.json({ error: "このリクエスト形式は使えません。" }, { status: 415 });
  }

  const actor = await requireRole("admin");
  if (actor instanceof Response) return actor;

  const id = idSchema.safeParse((await params).id);
  const options = optionsSchema.safeParse(await request.json().catch(() => null));
  if (!id.success || !options.success) return recoveryResponse({ error: "入力内容を確認してください。" }, 400);

  try {
    const token = newRecoveryToken();
    const hash = hashRecoveryToken(token);
    const url = new URL("/recover", appBaseUrl());
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (!hash || (url.protocol !== "https:" && !loopback) || url.username || url.password) {
      return recoveryResponse({ error: RECOVERY_UNAVAILABLE }, 503);
    }
    url.searchParams.set("token", token);
    if (new TextEncoder().encode(url.href).length > QR_MAX_BYTES) {
      return recoveryResponse({ error: "再登録URLの設定を確認してください。" }, 503);
    }

    const admin = createAdminClient();
    const { data: expiresAt, error } = await admin.rpc("issue_passkey_recovery_link", {
      p_user_id: id.data,
      p_token_hash: hash,
      p_created_by: actor.user_id,
      p_revoke_existing: options.data.revokeExisting,
    });
    if (error) {
      const unavailable = isMissingRelation(error);
      return recoveryResponse({ error: unavailable ? RECOVERY_UNAVAILABLE : "再登録リンクを発行できませんでした。" }, unavailable ? 503 : 500);
    }
    if (!expiresAt) return recoveryResponse({ error: "そのユーザーは見つかりません。" }, 404);
    return recoveryResponse({ url: url.href, expiresAt }, 201);
  } catch {
    return recoveryResponse({ error: RECOVERY_UNAVAILABLE }, 503);
  }
}
