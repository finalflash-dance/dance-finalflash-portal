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

/**
 * POST /api/slots/vacate  (SPEC.md §6.4.2 / §8.16 / v1.81)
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

  const { error: updateError } = await supabase
    .from("slots")
    .update({ status: "open", genre_id: null })
    .in("id", ids)
    .eq("status", "genre");
  if (updateError) {
    return Response.json(
      { error: `空きにできませんでした: ${updateError.message}` },
      { status: 500 },
    );
  }

  // 空きのコマに出欠は付かない。残すと集計や出欠表に幽霊の行が出る
  const { data: removedRows, error: removeError } = await admin
    .from("attendances")
    .delete()
    .in("slot_id", ids)
    .select("user_id");
  const removedAttendances = removeError ? 0 : (removedRows ?? []).length;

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

  const partial = (message: string) =>
    Response.json(
      { vacated: ids.length, removedAttendances, notified: 0, error: message },
      { status: 207 },
    );

  if (audience.error) {
    return partial(`空きにしましたが、お知らせの宛先を引けませんでした: ${audience.error}`);
  }
  if (removeError) {
    return partial(`空きにしましたが、出欠の記録を消せませんでした: ${removeError.message}`);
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
      return partial(`空きにしましたが、お知らせを配れませんでした: ${notifyError.message}`);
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

  return Response.json({
    vacated: ids.length,
    removedAttendances,
    notified: recipients.length,
  });
}
