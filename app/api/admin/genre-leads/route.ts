import { z } from "zod";

import { writeAuditLogs } from "@/lib/admin";
import { requireRole } from "@/lib/auth/guard";
import { GENRES, isActiveMember } from "@/lib/constants";
import { isMissingRelation } from "@/lib/schema-errors";
import { loadGenreLeads } from "@/lib/showcases";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Role } from "@/lib/types";

/**
 * PATCH /api/admin/genre-leads  (SPEC.md §8.19 / §3.10 / v1.97)
 *
 * 3役がジャンルの部門長を付け外しする。`genre_leads` は service role でしか書けないので、
 * ここを通らない限り誰も変えられない。付けた人・外した人は監査ログに残す。
 *
 * **全員ぶんではなく、足す人・外す人だけを受け取る。** 古い画面から送っても、
 * ほかの3役が変えたぶんを戻さないため (管理画面の名簿と同じ。§8.9)。
 */
export const runtime = "nodejs";

const GENRE_IDS: number[] = GENRES.map((g) => g.id);
const ids = z.array(z.uuid()).max(20);

const schema = z
  .object({
    genreId: z
      .number()
      .int()
      .refine((v) => GENRE_IDS.includes(v), "ジャンルを選択してください"),
    add: ids,
    remove: ids,
  })
  .refine((v) => v.add.length + v.remove.length > 0, { message: "変更する人がいません" })
  .refine((v) => v.add.every((id) => !v.remove.includes(id)), {
    message: "同じ人を付けることと外すことは、同時にできません",
  });

export async function PATCH(request: Request) {
  const guard = await requireRole("admin");
  if (guard instanceof Response) return guard;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "入力内容が不正です" },
      { status: 400 },
    );
  }
  const { genreId, add, remove } = parsed.data;
  const admin = createAdminClient();

  if (add.length > 0) {
    const { data, error } = await admin.from("profiles").select("user_id, role").in("user_id", add);
    if (error) {
      return Response.json({ error: `DBに接続できませんでした: ${error.message}` }, { status: 503 });
    }
    const active = ((data ?? []) as { user_id: string; role: Role }[]).filter((row) =>
      isActiveMember(row.role),
    );
    if (active.length !== new Set(add).size) {
      return Response.json(
        { error: "部門長にできるのは現役だけです。画面を更新して選び直してください。" },
        { status: 400 },
      );
    }
  }

  // 実際に変わった人だけを監査ログに残すので、書けた行を受け取る
  let added: string[] = [];
  let removed: string[] = [];
  if (add.length > 0) {
    const { data, error } = await admin
      .from("genre_leads")
      .upsert(
        add.map((userId) => ({ genre_id: genreId, user_id: userId })),
        { onConflict: "genre_id,user_id", ignoreDuplicates: true },
      )
      .select("user_id");
    if (error) return failed(error);
    added = ((data ?? []) as { user_id: string }[]).map((row) => row.user_id);
  }
  let removeError: { code?: string; message: string } | null = null;
  if (remove.length > 0) {
    const { data, error } = await admin
      .from("genre_leads")
      .delete()
      .eq("genre_id", genreId)
      .in("user_id", remove)
      .select("user_id");
    removeError = error;
    removed = ((data ?? []) as { user_id: string }[]).map((row) => row.user_id);
  }

  const entry = (userId: string, before: boolean) => ({
    actorId: guard.user_id,
    targetUserId: userId,
    action: "update_genre_lead" as const,
    detail: { genre_id: genreId, before: { lead: before }, after: { lead: !before } },
  });
  const warning = await writeAuditLogs(admin, [
    ...added.map((userId) => entry(userId, false)),
    ...removed.map((userId) => entry(userId, true)),
  ]);
  if (removeError) return failed(removeError);

  const leads = await loadGenreLeads(admin);
  return Response.json({
    // 読み直せなかったら null。画面は送ったとおりに変わったものとして出す
    leads: leads?.filter((lead) => lead.genreId === genreId) ?? null,
    ...(warning ? { warning } : {}),
  });
}

function failed(error: { code?: string; message: string }): Response {
  return isMissingRelation(error)
    ? Response.json(
        { error: "部門長を付けるにはデータベース更新(0045)の適用が必要です。" },
        { status: 503 },
      )
    : Response.json({ error: `更新に失敗しました: ${error.message}` }, { status: 500 });
}
