import { z } from "zod";

import { getCurrentProfile } from "@/lib/auth/session";
import { hasSupabaseEnv } from "@/lib/env";
import { isInviteToken } from "@/lib/invites";
import { hitRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/number-invites/join  (SPEC.md §6.3 / §8.17 / v1.95)
 *
 * 招待リンクからナンバーに参加する。入るのは**ログインしている本人だけ**。
 * リンクの期限と、閲覧のみでないことは DB の関数が確かめる (migration 0044)。
 */
export const runtime = "nodejs";

const schema = z.object({ token: z.string().refine(isInviteToken) });
const INVALID = "この招待リンクは使えません。主催に新しいリンクをもらってください。";

export async function POST(request: Request) {
  if (!hasSupabaseEnv()) {
    return Response.json({ error: "サーバーの設定が未完了です(Supabase 未接続)。" }, { status: 503 });
  }
  const profile = await getCurrentProfile();
  if (!profile) return Response.json({ error: "ログインしてください。" }, { status: 401 });

  if (!(await hitRateLimit(`number-join:user:${profile.user_id}`, 10, 60_000))) {
    return Response.json({ error: "試行回数が多すぎます。しばらく待ってからやり直してください" }, { status: 429 });
  }

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: INVALID }, { status: 404 });

  const { data, error } = await createAdminClient().rpc("join_number_by_invite", {
    p_token: parsed.data.token,
    p_user: profile.user_id,
  });
  if (error) {
    return error.code === "42501"
      ? Response.json({ error: "閲覧のみのアカウントでは参加できません。" }, { status: 403 })
      : Response.json({ error: "参加できませんでした。少し時間をおいてやり直してください。" }, { status: 503 });
  }
  if (!data) return Response.json({ error: INVALID }, { status: 404 });
  return Response.json({ numberId: data as string });
}
