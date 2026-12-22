/**
 * 空き時間の一覧 (SPEC.md §6.3 ナンバーの空き時間)
 *
 * 公開済みのコマから「これから申請できる空き」だけを取り出す純粋関数。
 * 区間の切り出しは申請シートと同じ lib/claims.ts の freeRanges() を通す
 * (一覧に出たのに申請できない、を作らないため)。
 */
import type { DayBlock } from "@/components/DayGrid";
import { freeRanges, type TimeRange } from "@/lib/claims";
import { CLAIM_STEP_MINUTES, fromMinutes, toMinutes } from "@/lib/time";
import type { DateString, TimeString } from "@/lib/types";

export interface FreeRow {
  block: DayBlock;
  range: TimeRange;
}

/** その日の、これから申請できる空き。早い順。過ぎた日は空、今日は今より前を落とす */
export function upcomingFreeRows(
  blocks: readonly DayBlock[],
  { date, today, now }: { date: DateString; today: DateString; now: TimeString },
): FreeRow[] {
  if (date < today) return [];
  // 申請は10分単位なので、今日は「今」を10分単位に切り上げた時刻から
  const earliest =
    date === today
      ? Math.ceil(toMinutes(now) / CLAIM_STEP_MINUTES) * CLAIM_STEP_MINUTES
      : 0;
  return blocks
    .filter((block) => block.status === "open")
    .flatMap((block) =>
      freeRanges(block, block.claims).flatMap((range) => {
        const start = Math.max(toMinutes(range.startTime), earliest);
        if (toMinutes(range.endTime) - start < CLAIM_STEP_MINUTES) return [];
        return [{ block, range: { startTime: fromMinutes(start), endTime: range.endTime } }];
      }),
    )
    .sort(
      (a, b) =>
        a.range.startTime.localeCompare(b.range.startTime) ||
        a.range.endTime.localeCompare(b.range.endTime) ||
        a.block.roomId - b.block.roomId,
    );
}

/** 日付 → 空きのある部屋の数。空きの無い日は入れない */
export function freeRoomCounts(
  blocksByDate: Record<DateString, readonly DayBlock[]>,
  { today, now }: { today: DateString; now: TimeString },
): Map<DateString, number> {
  const counts = new Map<DateString, number>();
  for (const [date, blocks] of Object.entries(blocksByDate)) {
    const rooms = new Set(
      upcomingFreeRows(blocks, { date, today, now }).map((row) => row.block.roomId),
    );
    if (rooms.size > 0) counts.set(date, rooms.size);
  }
  return counts;
}
