import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

const CONCURRENCY = 8;

export async function passkeyCounts(userIds: string[], currentUserId: string) {
  const counts = new Map<string, number>();
  if (userIds.length === 0) return counts;

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return counts;
  }

  async function load(userId: string) {
    const result = await admin.auth.admin.passkey.listPasskeys({ userId }).catch(() => null);
    if (!result || result.error || !Array.isArray(result.data)) return false;
    counts.set(userId, result.data.length);
    return true;
  }

  // 検証環境で未設定の場合、名簿全体分の呼び出しを行わない。
  if (!await load(currentUserId)) return counts;
  const remaining = userIds.filter((userId) => userId !== currentUserId);
  let next = 0;

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, remaining.length) }, async () => {
    while (next < remaining.length) {
      await load(remaining[next++]);
    }
  }));
  return counts;
}
