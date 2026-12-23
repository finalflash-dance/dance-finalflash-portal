import { after } from "next/server";
import { z } from "zod";

import { requireRole } from "@/lib/auth/guard";
import { GENRE_BY_ID } from "@/lib/constants";
import { loadGenreAudience } from "@/lib/genre-audience";
import { sendPush } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { formatDateLabel, formatTimeRange, todayInTokyo } from "@/lib/time";
import type { DateString } from "@/lib/types";
import { vacatePractice } from "@/lib/vacate";

/**
 * POST /api/slots/vacate  (SPEC.md §6.4.2 / §8.16 / v1.82)
 *
 * 公開済みの公式練を**空き**に戻し、対象の人に中止のお知らせを配る。
 * 出欠の窓の「公式練をやめて空きにする」から呼ぶ。消すのではなく空きにするのは、
 * 部屋の予約を残し、ほかの人が空き申請できるようにするため。
 *
 * 権限の使い分けは /api/slots/publish と同じ:
 *   - slots の更新は**セッションクライアント** (mod_slots が coordinator 以上を許す)
 *   - 出欠の削除とお知らせの insert だけ **service role** (他人の行に触るため)
 */
export const runtime = "nodejs";

const schema = z.object({
  /** まとめた部屋のコマ全部 (SPEC §6.4-1)。同じ練習なのでまとめて空きにする */
  ids: z.array(z.string().uuid()).min(1).max(10),
});

interface SlotRow {
  id: string;
  date: DateString;
  start_time: string;
  end_time: string;
  status: string;
  genre_id: number | null;
  target_generations: number[] | null;
  published: boolean;
  rooms: { name: string } | null;
}

export async function POST(request: Request) {
  const guard = await requireRole("coordinator");
  if (guard instanceof Response) return guard;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "コマの指定が不正です。" }, { status: 400 });
  }
  const ids = [...new Set(parsed.data.ids)];

  const supabase = await createClient();
  const { data, error: readError } = await supabase
    .from("slots")
    .select("id, date, start_time, end_time, status, genre_id, target_generations, published, rooms(name)")
    .in("id", ids);
  if (readError) {
    return Response.json(
      { error: `コマを確認できませんでした: ${readError.message}` },
      { status: 503 },
    );
  }

  const slots = (data ?? []) as unknown as SlotRow[];
  const first = slots[0];
  const samePractice =
    first !== undefined &&
    slots.length === ids.length &&
    slots.every(
      (slot) =>
        slot.status === "genre" &&
        slot.published &&
        slot.genre_id !== null &&
        slot.genre_id === first.genre_id &&
        slot.date === first.date,
    );
  if (!samePractice || first.genre_id === null) {
    return Response.json(
      { error: "公開済みの公式練ではないため、空きにできません。画面を開き直してください。" },
      { status: 409 },
    );
  }
  if (first.date < todayInTokyo()) {
    return Response.json(
      { error: "終わった練習は空きにできません。" },
      { status: 409 },
    );
  }

  const genreId = first.genre_id;
  const date = first.date;

  // 宛先は更新の**前**のコマで求める (空きにすると genre_id が消えて引けなくなる)。
  // 出欠の窓の参加者と同じ条件にする
  const admin = createAdminClient();
  const audience = await loadGenreAudience(admin, genreId, first.target_generations, date);

  const result = await vacatePractice(ids.length, {
    // 読んだときと同じ公式練のままのコマだけを変える。2人が同時に押したら、後の人は0件になる
    vacate: async () => {
      const { data: rows, error } = await supabase
        .from("slots")
        .update({ status: "open", genre_id: null })
        .in("id", ids)
        .eq("status", "genre")
        .eq("genre_id", genreId)
        .eq("date", date)
        .eq("published", true)
        .select("id");
      return { ids: (rows ?? []).map((row) => row.id as string), error: error?.message };
    },
    removeAttendances: async () => {
      const { data: rows, error } = await admin
        .from("attendances")
        .delete()
        .in("slot_id", ids)
        .select("user_id");
      return { count: (rows ?? []).length, error: error?.message };
    },
    // 対象期は DB のトリガ (0030) が入れ直す。0030 が無い DB のために値も渡す
    restore: async (vacatedIds) => {
      const { data: rows, error } = await supabase
        .from("slots")
        .update({ status: "genre", genre_id: genreId, target_generations: first.target_generations })
        .in("id", vacatedIds)
        .eq("status", "open")
        .select("id");
      if (error) return { error: error.message };
      return (rows ?? []).length === vacatedIds.length ? {} : { error: "コマが変わっていました" };
    },
  });

  if (result.kind === "conflict") {
    return Response.json(
      { error: "ほかの人が先に変えたため、空きにできませんでした。画面を開き直してください。" },
      { status: 409 },
    );
  }
  if (result.kind === "failed") {
    return Response.json(
      { error: `空きにできませんでした。${result.error}` },
      { status: 500 },
    );
  }
  const removedAttendances = result.removed;

  const genreCode = GENRE_BY_ID.get(genreId)?.code ?? "";
  const startTime = slots.map((s) => s.start_time.slice(0, 5)).sort()[0];
  const endTime = slots.map((s) => s.end_time.slice(0, 5)).sort().at(-1) ?? startTime;
  const places = [...new Set(slots.map((s) => s.rooms?.name).filter(Boolean))].join("・");
  const title = `${formatDateLabel(date)} ${genreCode} の公式練が中止になりました`;
  const body = `${places ? `${places} ` : ""}${formatTimeRange(startTime, endTime)} は空きになりました`;

  // 押した本人には送らない (自分でした操作の通知は邪魔なだけ。SPEC §6.6)
  const recipients = audience.error
    ? []
    : audience.people.map((p) => p.userId).filter((id) => id !== guard.user_id);

  const partial = (message: string, notified = 0) =>
    Response.json(
      { vacated: ids.length, removedAttendances, notified, error: message },
      { status: 207 },
    );

  if (audience.error) {
    return partial("空きにしましたが、お知らせは送れませんでした");
  }

  if (recipients.length > 0) {
    const { error: notifyError } = await admin.from("notifications").insert(
      recipients.map((userId) => ({
        user_id: userId,
        type: "schedule_updated" as const,
        title,
        body,
      })),
    );
    if (notifyError) {
      return partial("空きにしましたが、お知らせは送れませんでした");
    }

    // 端末の通知は応答のあとで送る (人数ぶんの送信を待たせない。SPEC §6.6)
    after(async () => {
      await sendPush({
        category: "schedule",
        userIds: recipients,
        payload: { title, url: `/?date=${date}`, tag: `vacate-${ids[0]}` },
      });
    });
  }

  // 空きにはなっているので、お知らせは配ったうえで伝える
  if (result.attendanceError !== undefined) {
    return partial("空きにしましたが、出欠の記録が残りました", recipients.length);
  }

  return Response.json({
    vacated: ids.length,
    removedAttendances,
    notified: recipients.length,
  });
}
