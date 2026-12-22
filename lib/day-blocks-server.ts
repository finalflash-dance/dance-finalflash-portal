/**
 * 公開済みのコマと空き申請を読み、画面で使う形 (DayBlock) にそろえる (SPEC.md §6.1 / §6.3)
 *
 * ホーム (/) とナンバーの空き時間 (/numbers/[id]/free) の両方で使う。ホームの page.tsx から移した。
 * 非参加のナンバー練の伏せ方 (§6.1 / v1.58) を2か所に書かないため、必ずここを通す。
 */
import "server-only";

import type { DayBlock } from "@/components/DayGrid";
import { claimVisibleNote } from "@/lib/claims";
import { GENRE_BY_ID } from "@/lib/constants";
import { isMissingRelation } from "@/lib/schema-errors";
import { selectAll } from "@/lib/supabase/select-all";
import type { createClient } from "@/lib/supabase/server";
import { addMonths, endOfMonth, normalizeTime, startOfMonth } from "@/lib/time";
import type { ClaimUsageType, DateString, SlotStatus } from "@/lib/types";

type ClaimRow = {
  id: string;
  user_id: string;
  start_time: string;
  end_time: string;
  purpose: string | null;
  usage_type?: ClaimUsageType | null;
  genre_id?: number | null;
  number_id?: string | null;
  numbers?: { name: string } | null;
  profiles: { username: string } | null;
};

export type SlotRow = {
  id: string;
  date: DateString;
  start_time: string;
  end_time: string;
  room_id: number;
  status: SlotStatus;
  genre_id: number | null;
  target_generations: number[] | null;
  note: string | null;
  claims: ClaimRow[] | null;
};

export const SLOT_COLUMNS_V2 =
  "id, date, start_time, end_time, room_id, status, genre_id, target_generations, note," +
  " claims(id, user_id, start_time, end_time, purpose, usage_type, genre_id, number_id, numbers(name), profiles(username))";

export const SLOT_COLUMNS_V1 =
  "id, date, start_time, end_time, room_id, status, genre_id, target_generations, note," +
  " claims(id, user_id, start_time, end_time, purpose, profiles(username))";

/** 公開済みのコマを [from, to] で全部読む。月ごとに並行で、各月は1000行ごとに読み足す */
export async function readPublishedSlots(
  supabase: Awaited<ReturnType<typeof createClient>>,
  from: DateString,
  to: DateString,
) {
  const fetchWithColumns = async (columns: string) => {
    const months: { start: DateString; end: DateString }[] = [];
    for (let month = startOfMonth(from); month <= to; month = addMonths(month, 1)) {
      const end = endOfMonth(month);
      months.push({ start: month < from ? from : month, end: end > to ? to : end });
    }
    const results = await Promise.all(
      months.map(({ start, end }) =>
        selectAll((rowFrom, rowTo) =>
          supabase
            .from("slots")
            .select(columns)
            .eq("published", true)
            .gte("date", start)
            .lte("date", end)
            .order("date")
            .order("start_time")
            .order("id")
            .range(rowFrom, rowTo),
        ),
      ),
    );
    return {
      data: results.flatMap((r) => r.data) as unknown[],
      error: results.find((r) => r.error)?.error ?? null,
    };
  };

  const v2 = await fetchWithColumns(SLOT_COLUMNS_V2);
  if (isMissingRelation(v2.error)) {
    const v1 = await fetchWithColumns(SLOT_COLUMNS_V1);
    return { ...v1, v2: false };
  }
  return { ...v2, v2: true };
}

/** コマを日付ごとにまとめる。クライアントは選んだ日で引くだけで済む */
export function toBlocksByDate(
  rows: SlotRow[],
  viewer: {
    currentUserId: string;
    isAdmin: boolean;
    myGenreIdSet: Set<number>;
    myNumberIdSet: Set<string>;
    snapshotMap: Map<string, string>;
  },
): Record<DateString, DayBlock[]> {
  const byDate: Record<DateString, DayBlock[]> = {};
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    (byDate[row.date] ??= []).push({
      id: row.id,
      roomId: row.room_id,
      startTime: normalizeTime(row.start_time),
      endTime: normalizeTime(row.end_time),
      status: row.status,
      genreCode: row.genre_id
        ? (GENRE_BY_ID.get(row.genre_id)?.code ?? null)
        : null,
      targetGenerations: row.target_generations,
      note: row.note,
      claims: (row.claims ?? []).map((claim) => {
        const usageType: ClaimUsageType = claim.usage_type ?? "legacy";
        const isMine = claim.user_id === viewer.currentUserId;
        const username = claim.profiles?.username ?? "(不明)";
        const startTime = normalizeTime(claim.start_time);
        const endTime = normalizeTime(claim.end_time);

        if (usageType === "number") {
          const isMember =
            claim.number_id != null && viewer.myNumberIdSet.has(claim.number_id);
          const canSee = viewer.isAdmin || isMember;
          const numberMasked = !canSee;
          return {
            id: claim.id,
            userId: claim.user_id,
            username,
            startTime,
            endTime,
            usageType,
            genreId: null,
            genreCode: null,
            numberId: canSee ? (claim.number_id ?? null) : null,
            numberName: canSee
              ? (claim.numbers?.name ?? viewer.snapshotMap.get(claim.id) ?? null)
              : null,
            numberMasked,
            isMine,
            isParticipant: isMember,
            purpose: claimVisibleNote({
              usageType,
              numberMasked,
              purpose: claim.purpose,
            }),
          };
        }

        if (usageType === "genre") {
          const genreId = claim.genre_id ?? null;
          return {
            id: claim.id,
            userId: claim.user_id,
            username,
            startTime,
            endTime,
            usageType,
            genreId,
            genreCode: genreId != null ? (GENRE_BY_ID.get(genreId)?.code ?? null) : null,
            numberId: null,
            numberName: null,
            numberMasked: false,
            isMine,
            isParticipant: genreId != null && viewer.myGenreIdSet.has(genreId),
            purpose: claim.purpose,
          };
        }

        return {
          id: claim.id,
          userId: claim.user_id,
          username,
          startTime,
          endTime,
          // バトル・セッション会 (0043) と、用途の無い旧データ
          usageType,
          genreId: null,
          genreCode: null,
          numberId: null,
          numberName: null,
          numberMasked: false,
          isMine,
          isParticipant: isMine,
          purpose: claim.purpose,
        };
      }),
    });
  }
  return byDate;
}
