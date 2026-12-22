import { notFound, redirect } from "next/navigation";

import { ErrorMessage } from "@/components/ui";
import { SetupNotice } from "@/components/SetupNotice";
import { getCurrentProfile } from "@/lib/auth/session";
import { canWrite } from "@/lib/constants";
import { readPublishedSlots, toBlocksByDate, type SlotRow } from "@/lib/day-blocks-server";
import { hasSupabaseEnv } from "@/lib/env";
import { freeRoomCounts } from "@/lib/free-slots";
import { createClient } from "@/lib/supabase/server";
import {
  addMonths,
  endOfMonth,
  isValidDateString,
  normalizeTime,
  nowTimeInTokyo,
  todayInTokyo,
} from "@/lib/time";
import type { DateString } from "@/lib/types";

import { FreeSlotsClient } from "./FreeSlotsClient";

/**
 * ナンバーの空き時間 (SPEC.md §6.3 / §7)
 *
 * **そのナンバーのメンバーだけ**の画面 (申請できる人 = RLS `ins_claims` と同じ)。
 * 非メンバーは詳細と同じく 404。OB と閲覧のみは申請できないのでナンバーの画面へ戻す。
 */
export default async function NumberFreeSlotsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  if (!hasSupabaseEnv()) {
    return <SetupNotice />;
  }

  const profile = await getCurrentProfile();
  if (!profile) {
    redirect("/login");
  }

  const [{ id }, { date }] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const today = todayInTokyo();
  const now = nowTimeInTokyo();
  const wanted: DateString | null =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date) && isValidDateString(date) && date >= today
      ? date
      : null;
  // 今日から、開いた月の2か月先まで。その先の月へ進んだら ?date= で読み直す
  const rangeEnd = endOfMonth(addMonths(wanted ?? today, 2));

  const [{ data }, slotsResult] = await Promise.all([
    supabase
      .from("numbers")
      .select("id, name, number_members(user_id), number_events(id, date, start_time, end_time, place)")
      .eq("id", id)
      .maybeSingle(),
    readPublishedSlots(supabase, today, rangeEnd),
  ]);

  const row = data as unknown as {
    id: string;
    name: string;
    number_members: { user_id: string }[] | null;
    number_events:
      | { id: string; date: DateString; start_time: string; end_time: string; place: string }[]
      | null;
  } | null;
  if (!row || !(row.number_members ?? []).some((m) => m.user_id === profile.user_id)) {
    notFound();
  }
  if (profile.role === "ob" || !canWrite(profile.role)) {
    redirect(`/numbers/${id}`);
  }

  const blocksByDate = toBlocksByDate((slotsResult.data ?? []) as SlotRow[], {
    currentUserId: profile.user_id,
    isAdmin: profile.role === "admin",
    myGenreIdSet: new Set(),
    myNumberIdSet: new Set([row.id]),
    snapshotMap: new Map(),
  });

  // このナンバーの練習 = 日程 + 空き申請 (申請はコマと一緒に読んである)
  const practices = [
    ...(row.number_events ?? []).map((event) => ({
      id: event.id,
      date: event.date,
      startTime: normalizeTime(event.start_time),
      endTime: normalizeTime(event.end_time),
      place: event.place,
    })),
    ...Object.entries(blocksByDate).flatMap(([day, blocks]) =>
      blocks.flatMap((block) =>
        block.claims
          .filter((claim) => claim.numberId === row.id)
          .map((claim) => ({
            id: claim.id,
            date: day,
            startTime: claim.startTime,
            endTime: claim.endTime,
            place: "",
          })),
      ),
    ),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));

  // 開いた直後は、いちばん近い空きのある日
  const nearest = [...freeRoomCounts(blocksByDate, { today, now }).keys()].sort()[0];

  return (
    <>
      {slotsResult.error ? (
        <div className="mx-auto max-w-2xl px-4 pt-2">
          <ErrorMessage>空き時間を取得できませんでした: {slotsResult.error.message}</ErrorMessage>
        </div>
      ) : null}
      <FreeSlotsClient
        // 先の月へ進んで読み直したときだけ作り直す (申請のあとの読み直しでは、見ていた日のまま)
        key={wanted ?? "nearest"}
        number={{ id: row.id, name: row.name }}
        practices={practices}
        blocksByDate={blocksByDate}
        initialDate={wanted ?? nearest ?? today}
        today={today}
        now={now}
        rangeEnd={rangeEnd}
        currentUserId={profile.user_id}
      />
    </>
  );
}
