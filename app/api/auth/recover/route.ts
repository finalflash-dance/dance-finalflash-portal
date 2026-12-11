import { isAuthJsonRequest } from "@/lib/auth/json-request";
import { issueSession } from "@/lib/auth/issue-session";
import { hashRecoveryToken, readRecoveryLink, recoveryResponse, RECOVERY_FAILED, RECOVERY_INVALID, RECOVERY_UNAVAILABLE } from "@/lib/auth/recovery-link";
import { hasSupabaseEnv } from "@/lib/env";
import { clientIp, hitRateLimit } from "@/lib/rate-limit";
import { isMissingRelation } from "@/lib/schema-errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!isAuthJsonRequest(request)) {
    return Response.json({ error: "このリクエスト形式は使えません。" }, { status: 415 });
  }

  if (!hasSupabaseEnv()) return recoveryResponse({ error: RECOVERY_UNAVAILABLE }, 503);
  if (!await hitRateLimit(`recover:ip:${clientIp(request)}`, 5, 60_000)) {
    return recoveryResponse({ error: "試行回数が多すぎます。1分ほど待ってください。" }, 429);
  }

  const body = await request.json().catch(() => null);
  const hash = hashRecoveryToken(body?.token);
  if (!hash) return recoveryResponse({ error: RECOVERY_INVALID }, 400);

  let consumed = false;
  try {
    const admin = createAdminClient();
    const link = await readRecoveryLink(admin, hash);
    if (link.kind === "invalid") return recoveryResponse({ error: RECOVERY_INVALID }, 400);
    if (link.kind !== "valid") return recoveryResponse({ error: RECOVERY_UNAVAILABLE }, 503);

    // メールは認証済みの対象から引く。旧Google登録者はダミーメールではない。
    const [account, existing] = await Promise.all([
      admin.auth.admin.getUserById(link.userId),
      admin.auth.admin.passkey.listPasskeys({ userId: link.userId }),
    ]);
    const user = account.data?.user;
    if (account.error || !user?.email || !user.email_confirmed_at || existing.error || !existing.data) {
      return recoveryResponse({ error: RECOVERY_UNAVAILABLE }, 503);
    }

    // 有効期限・未使用をDBで判定し、成功した1人だけが旧鍵を削除しログインする。
    const result = await admin.rpc("consume_passkey_recovery_link", { p_token_hash: hash });
    if (result.error) {
      return recoveryResponse({ error: isMissingRelation(result.error) ? RECOVERY_UNAVAILABLE : RECOVERY_FAILED }, 503);
    }
    if (result.data !== link.userId) return recoveryResponse({ error: RECOVERY_INVALID }, 400);
    consumed = true;

    if (link.revokeExisting) {
      const deletions = await Promise.all(existing.data.map(({ id }) =>
        admin.auth.admin.passkey.deletePasskey({ userId: link.userId, passkeyId: id }),
      ));
      if (deletions.some(({ error }) => error && error.status !== 404)) {
        return recoveryResponse({ error: RECOVERY_FAILED }, 503);
      }
    }

    if (!await issueSession(admin, await createClient(), user.email, link.userId)) {
      return recoveryResponse({ error: RECOVERY_FAILED }, 503);
    }
    return recoveryResponse({ ok: true });
  } catch {
    return recoveryResponse({ error: consumed ? RECOVERY_FAILED : RECOVERY_UNAVAILABLE }, 503);
  }
}
