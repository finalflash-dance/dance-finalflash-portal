import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { writeAuditLogs, type AuditEntry } from "@/lib/admin";
import { requireRole } from "@/lib/auth/guard";
import { GENRES, isActiveMember } from "@/lib/constants";
import { isMissingRelation } from "@/lib/schema-errors";
import {
  SHOWCASE_EVENT_KINDS,
  loadShowcaseEvents,
  showcaseEventLabel,
  type ShowcaseEventKind,
} from "@/lib/showcase-events";
import { createAdminClient } from "@/lib/supabase/admin";
import { isValidDateString, todayInTokyo } from "@/lib/time";
import type { DateString, Role } from "@/lib/types";

/**
 * PUT / DELETE /api/admin/showcase-events  (SPEC.md §8.20 / §3.10 / v1.97)
 *
 * 3役が行事 (フレパ・大祭・クリパ・追いコン) の本番の日と、ジャンルごとのコレオを決める。
 * どの表も service role でしか書けないので、ここを通らない限り誰も変えられない。
 *
 * **変えたジャンルの、足す人・外す人だけを受け取る。** 古い画面から送っても、
 * ほかの3役が変えたぶんを戻さないため (genre-leads と同じ)。
 */
export const runtime = "nodejs";

const GENRE_IDS: number[] = GENRES.map((g) => g.id);
const KINDS = SHOWCASE_EVENT_KINDS.map((item) => item.kind) as [ShowcaseEventKind, ...ShowcaseEventKind[]];
const ids = z.array(z.uuid()).max(30);

const genreSchema = z
  .object({
    genreId: z
      .number()
      .int()
      .refine((v) => GENRE_IDS.includes(v), "ジャンルを選択してください"),
    skipped: z.boolean().optional(),
    add: ids,
    remove: ids,
  })
  .refine((v) => v.add.every((id) => !v.remove.includes(id)), {
    message: "同じ人を付けることと外すことは、同時にできません",
  })
  .refine((v) => !(v.skipped && v.add.length > 0), {
    message: "出ないジャンルのコレオは決められません",
  });

const putSchema = z.object({
  id: z.uuid().nullable(),
  kind: z.enum(KINDS),
  performanceDate: z.string().refine(isValidDateString, "本番の日を正しく入れてください"),
  genres: z
    .array(genreSchema)
    .max(GENRE_IDS.length)
    .refine((v) => new Set(v.map((g) => g.genreId)).size === v.length, "ジャンルが重なっています"),
});

const deleteSchema = z.object({ id: z.uuid() });

type DbError = { code?: string; message: string };

export async function PUT(request: Request) {
  const guard = await requireRole("admin");
  if (guard instanceof Response) return guard;

  const parsed = putSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error);
  const { id, kind, performanceDate, genres } = parsed.data;
  const today = todayInTokyo();
  if (performanceDate < today) {
    return Response.json({ error: "本番の日は今日からあとにしてください。" }, { status: 400 });
  }

  const admin = createAdminClient();
  const adding = [...new Set(genres.flatMap((genre) => genre.add))];
  if (adding.length > 0) {
    const { data, error } = await admin
      .from("profiles")
      .select("user_id, role")
      .in("user_id", adding);
    if (error) {
      return Response.json({ error: `DBに接続できませんでした: ${error.message}` }, { status: 503 });
    }
    const active = ((data ?? []) as { user_id: string; role: Role }[]).filter((row) =>
      isActiveMember(row.role),
    );
    if (active.length !== adding.length) {
      return Response.json(
        { error: "コレオにできるのは現役だけです。画面を更新して選び直してください。" },
        { status: 400 },
      );
    }
  }

  // 途中で失敗しても、そこまでに変わったぶんは監査ログに残す
  const audit: AuditEntry[] = [];
  const saved = await save(admin, guard.user_id, { id, kind, performanceDate, genres }, audit);
  const warning = await writeAuditLogs(admin, audit);
  if (saved instanceof Response) return saved;
  return respond(admin, today, warning);
}

export async function DELETE(request: Request) {
  const guard = await requireRole("admin");
  if (guard instanceof Response) return guard;

  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error);

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("showcase_events")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, kind, performance_date");
  if (error) return failed(error);
  const rows = (data ?? []) as EventRow[];
  if (rows.length === 0) return gone();
  const warning = await writeAuditLogs(admin, [
    {
      actorId: guard.user_id,
      targetUserId: null,
      action: "update_showcase_event",
      detail: { event_id: rows[0].id, kind: rows[0].kind, before: { performance_date: rows[0].performance_date }, after: null },
    },
  ]);
  return respond(admin, todayInTokyo(), warning);
}

interface EventRow {
  id: string;
  kind: ShowcaseEventKind;
  performance_date: DateString;
}

async function save(
  admin: SupabaseClient,
  actorId: string,
  input: z.infer<typeof putSchema>,
  audit: AuditEntry[],
): Promise<Response | null> {
  const { kind, performanceDate } = input;
  let eventId = input.id;

  if (eventId) {
    const { data: before, error: readError } = await admin
      .from("showcase_events")
      .select("id, kind, performance_date")
      .eq("id", eventId)
      .maybeSingle();
    if (readError) return failed(readError);
    const row = before as EventRow | null;
    if (!row) return gone();
    if (row.performance_date !== performanceDate) {
      const { error } = await admin
        .from("showcase_events")
        .update({ performance_date: performanceDate })
        .eq("id", eventId);
      if (error) return failed(error, { kind: row.kind, performanceDate });
      audit.push({
        actorId,
        targetUserId: null,
        action: "update_showcase_event",
        detail: {
          event_id: eventId,
          kind: row.kind,
          before: { performance_date: row.performance_date },
          after: { performance_date: performanceDate },
        },
      });
    }
  } else {
    const { data, error } = await admin
      .from("showcase_events")
      .insert({ kind, performance_date: performanceDate, created_by: actorId })
      .select("id")
      .single();
    if (error) return failed(error, { kind, performanceDate });
    eventId = (data as { id: string }).id;
    audit.push({
      actorId,
      targetUserId: null,
      action: "update_showcase_event",
      detail: { event_id: eventId, kind, before: null, after: { performance_date: performanceDate } },
    });
  }

  // 枠は9ジャンルぶん。前の保存が途中で止まっていても、足りないぶんだけ作る
  const { error: createError } = await admin.from("showcases").upsert(
    GENRE_IDS.map((genreId) => ({ event_id: eventId, genre_id: genreId })),
    { onConflict: "event_id,genre_id", ignoreDuplicates: true },
  );
  if (createError) return failed(createError);

  if (input.genres.length === 0) return null;
  const { data: showcaseData, error: showcaseError } = await admin
    .from("showcases")
    .select("id, genre_id, skipped")
    .eq("event_id", eventId);
  if (showcaseError) return failed(showcaseError);
  const showcases = new Map(
    ((showcaseData ?? []) as { id: string; genre_id: number; skipped: boolean }[]).map((row) => [
      row.genre_id,
      row,
    ]),
  );

  for (const genre of input.genres) {
    const showcase = showcases.get(genre.genreId);
    if (!showcase) return gone();
    const where = { event_id: eventId, genre_id: genre.genreId };

    // コレオを足したら、ほかの3役が「出ない」にしていても「出る」に戻す
    const skipped = genre.add.length > 0 ? false : genre.skipped;
    if (skipped !== undefined && skipped !== showcase.skipped) {
      const { error } = await admin.from("showcases").update({ skipped }).eq("id", showcase.id);
      if (error) return failed(error);
      audit.push({
        actorId,
        targetUserId: null,
        action: "update_showcase_event",
        detail: { ...where, before: { skipped: !skipped }, after: { skipped } },
      });
    }

    if (skipped) {
      // 入っていた練習は、枠に入っていないふつうの練習に戻す
      for (const table of ["genre_practices", "claims"] as const) {
        const { error } = await admin
          .from(table)
          .update({ showcase_id: null })
          .eq("showcase_id", showcase.id);
        if (error) return failed(error);
      }
    }

    const changed = (userId: string, before: boolean): AuditEntry => ({
      actorId,
      targetUserId: userId,
      action: "update_choreographer",
      detail: { ...where, before: { choreographer: before }, after: { choreographer: !before } },
    });
    if (genre.add.length > 0) {
      const { data, error } = await admin
        .from("showcase_choreographers")
        .upsert(
          genre.add.map((userId) => ({ showcase_id: showcase.id, user_id: userId })),
          { onConflict: "showcase_id,user_id", ignoreDuplicates: true },
        )
        .select("user_id");
      if (error) return failed(error);
      audit.push(...((data ?? []) as { user_id: string }[]).map((row) => changed(row.user_id, false)));
    }
    if (skipped || genre.remove.length > 0) {
      let query = admin.from("showcase_choreographers").delete().eq("showcase_id", showcase.id);
      // 「出ない」にしたら全員外す
      if (!skipped) query = query.in("user_id", genre.remove);
      const { data, error } = await query.select("user_id");
      if (error) return failed(error);
      audit.push(...((data ?? []) as { user_id: string }[]).map((row) => changed(row.user_id, true)));
    }
  }
  return null;
}

async function respond(admin: SupabaseClient, today: DateString, warning: string | null) {
  const { events, error } = await loadShowcaseEvents(admin, today);
  // 保存はできている。読み直せなかったら null を返し、画面が開き直しを促す
  if (error) console.error("[showcase-events] 読み直せませんでした", error);
  return Response.json({ events, ...(warning ? { warning } : {}) });
}

function invalid(error: z.ZodError): Response {
  return Response.json(
    { error: error.issues[0]?.message ?? "入力内容が不正です" },
    { status: 400 },
  );
}

function gone(): Response {
  return Response.json(
    { error: "この行事は、ほかの3役が削除したようです。画面を更新してください。" },
    { status: 404 },
  );
}

function failed(
  error: DbError,
  event?: { kind: ShowcaseEventKind; performanceDate: DateString },
): Response {
  if (isMissingRelation(error)) {
    return Response.json(
      { error: "コレオを決めるにはデータベース更新(0045)の適用が必要です。" },
      { status: 503 },
    );
  }
  if (error.code === "23505" && event) {
    return Response.json(
      {
        error: `${event.performanceDate.slice(0, 4)}年の${showcaseEventLabel(event.kind)}は、もう登録されています。画面を更新してください。`,
      },
      { status: 409 },
    );
  }
  return Response.json({ error: `更新に失敗しました: ${error.message}` }, { status: 500 });
}
