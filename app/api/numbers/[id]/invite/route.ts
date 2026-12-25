import { z } from "zod";

import { getCurrentProfile } from "@/lib/auth/session";
import { hasSupabaseEnv } from "@/lib/env";
import { newInviteToken } from "@/lib/invites";
import { readNumberInvite } from "@/lib/number-invites";
import { isMissingRelation } from "@/lib/schema-errors";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/numbers/[id]/invite  (SPEC.md §6.3 / §8.17 / v1.95)
 *
 * ナンバーの招待リンクを作る(作り直す)・止める。**主催だけ**。
 * 主催かどうかは DB の関数が確かめる (migration 0044)。
 */
export const runtime = "nodejs";

const schema = z.object({ action: z.enum(["issue", "stop"]) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasSupabaseEnv()) {
    return Response.json({ error: "サーバーの設定が未完了です(Supabase 未接続)。" }, { status: 503 });
  }
  const profile = await getCurrentProfile();
  if (!profile) return Response.json({ error: "ログインしてください。" }, { status: 401 });

  const { id } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !z.uuid().safeParse(id).success) {
    return Response.json({ error: "入力内容が不正です" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } =
    parsed.data.action === "issue"
      ? await admin.rpc("issue_number_invite", { p_number: id, p_user: profile.user_id, p_token: newInviteToken() })
      : await admin.rpc("stop_number_invite", { p_number: id, p_user: profile.user_id });
  if (error) {
    if (error.code === "42501") {
      return Response.json({ error: "招待リンクを扱えるのは主催だけです。" }, { status: 403 });
    }
    return Response.json(
      {
        error: isMissingRelation(error)
          ? "招待リンクの準備ができていません(migration 0044 が未適用です)。"
          : "保存できませんでした。",
      },
      { status: 503 },
    );
  }

  return Response.json({ invite: (await readNumberInvite(id, admin)) ?? null });
}
