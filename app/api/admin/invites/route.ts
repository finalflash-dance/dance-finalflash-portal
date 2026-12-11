import { z } from "zod";

import { requireRole } from "@/lib/auth/guard";
import { INVITE_DAYS, newInviteToken, readOpenInvite } from "@/lib/invites";
import { isMissingRelation } from "@/lib/schema-errors";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/admin/invites  (SPEC.md §3.2 / §8.9 / v1.67)
 *
 * 新メンバーの招待URLを作る・期限を変える・受付を止める。3役だけ。
 * 書き込みと監査ログは DB の関数で1回に行う (migration 0039)。
 */
export const runtime = "nodejs";

const days = z.number().int().refine((v) => (INVITE_DAYS as readonly number[]).includes(v), "期限を選んでください");
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("issue"), days }),
  z.object({ action: z.literal("days"), days }),
  z.object({ action: z.literal("stop") }),
]);

export async function POST(request: Request) {
  const guard = await requireRole("admin");
  if (guard instanceof Response) return guard;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "入力内容が不正です" }, { status: 400 });
  }

  const admin = createAdminClient();
  const body = parsed.data;
  const { error } =
    body.action === "issue"
      ? await admin.rpc("issue_signup_invite", { p_token: newInviteToken(), p_created_by: guard.user_id, p_days: body.days })
      : body.action === "days"
        ? await admin.rpc("set_signup_invite_days", { p_created_by: guard.user_id, p_days: body.days })
        : await admin.rpc("stop_signup_invite", { p_created_by: guard.user_id });

  if (error) {
    return Response.json(
      {
        error: isMissingRelation(error)
          ? "招待URLの準備ができていません(migration 0039 が未適用です)。"
          : "保存できませんでした。",
      },
      { status: 503 },
    );
  }

  const result = await readOpenInvite(admin);
  return Response.json({ invite: result.kind === "ok" ? result.invite : null });
}
