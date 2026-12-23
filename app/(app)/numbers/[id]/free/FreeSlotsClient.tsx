"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { ClaimSheet } from "@/components/ClaimSheet";
import { DayGrid, type DayBlock } from "@/components/DayGrid";
import { LabelCalendar } from "@/components/LabelCalendar";
import { DaySwipe } from "@/components/motion/DaySwipe";
import { Segmented, groupClass } from "@/components/ui";
import type { ClaimGenreOption, TimeRange } from "@/lib/claims";
import { freeRoomCounts, upcomingFreeRows } from "@/lib/free-slots";
import { numberColor, practicesByDate } from "@/lib/numbers";
import { useRoomById } from "@/lib/rooms";
import {
  addDays,
  addMonths,
  daysInMonth,
  formatDate,
  formatDateLabel,
  parseDate,
  startOfMonth,
} from "@/lib/time";
import type { DateString, TimeString } from "@/lib/types";

/**
 * ナンバーの空き時間 (SPEC.md §6.3)
 *
 * ホームのカレンダーと同じ部品 (月表示・部屋の表・申請シート) を並べ、
 * 空きを押すとそのナンバーの練習として申請できる。
 * 月表示には、このナンバーの練習 (開始時刻) と空きのある部屋の数を出す。
 */

/** 申請シートにジャンルを渡さない (毎回新しい配列を渡すと読み直しが止まらない) */
const NO_GENRES: ClaimGenreOption[] = [];

export interface NumberPractice {
  id: string;
  date: DateString;
  startTime: TimeString;
  endTime: TimeString;
  place: string;
}

export function FreeSlotsClient({
  number,
  practices,
  blocksByDate,
  initialDate,
  today,
  now,
  rangeEnd,
  currentUserId,
}: {
  number: { id: string; name: string };
  /** このナンバーの練習 (日程と空き申請) */
  practices: NumberPractice[];
  blocksByDate: Record<DateString, DayBlock[]>;
  initialDate: DateString;
  today: DateString;
  /** 開いた時刻。今日の終わった空きを出さないため (サーバーで読み、描画をそろえる) */
  now: TimeString;
  /** 読み込んである最後の日。先の月へ進んだら読み直す */
  rangeEnd: DateString;
  currentUserId: string;
}) {
  const router = useRouter();
  const roomById = useRoomById();
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [view, setView] = useState<"list" | "rooms">("list");
  const [claiming, setClaiming] = useState<{ slot: DayBlock; range: TimeRange } | null>(null);
  const [loading, startLoading] = useTransition();

  const myNumbers = useMemo(
    () => [{ id: number.id, name: number.name }],
    [number.id, number.name],
  );
  const eventsByDate = useMemo(
    () => practicesByDate(number.id, practices),
    [number.id, practices],
  );
  const freeRooms = useMemo(
    () => freeRoomCounts(blocksByDate, { today, now }),
    [blocksByDate, today, now],
  );
  const dayBlocks = blocksByDate[selectedDate] ?? [];
  const rows = upcomingFreeRows(dayBlocks, { date: selectedDate, today, now });

  function selectDate(date: DateString) {
    // 申請できるのは今日から。今月より前へは戻らない
    if (date < startOfMonth(today)) return;
    if (date > rangeEnd) {
      startLoading(() => {
        router.replace(`${window.location.pathname}?date=${encodeURIComponent(date)}`);
      });
      return;
    }
    setSelectedDate(date);
  }

  return (
    <main className="mx-auto max-w-2xl space-y-3 px-4 py-3">
      <div className="space-y-1 pt-1">
        <h1 className="text-[30px] font-bold leading-tight">空き時間</h1>
        <p className="flex items-center gap-2 text-[14px] text-[var(--muted)]">
          <span
            aria-hidden
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: numberColor(number.id).bg }}
          />
          <span className="min-w-0 truncate">{number.name}</span>
        </p>
      </div>

      <div aria-busy={loading} className={loading ? "opacity-50 transition-opacity" : ""}>
        <LabelCalendar
          basePath={`/numbers/${number.id}/free`}
          monthAnchor={startOfMonth(selectedDate)}
          selectedDate={selectedDate}
          today={today}
          eventsByDate={eventsByDate}
          freeRooms={freeRooms}
          onSelectDate={selectDate}
          onChangeMonth={(diff) => {
            // その月でいちばん早い空きの日へ。無ければ同じ日付 (月末を越える日は、その月の末日に寄せる)
            const { year, month } = parseDate(addMonths(selectedDate, diff));
            const { day } = parseDate(selectedDate);
            const next = formatDate(year, month, Math.min(day, daysInMonth(year, month)));
            const free = [...freeRooms.keys()]
              .filter((date) => startOfMonth(date) === startOfMonth(next))
              .sort()[0];
            selectDate(free ?? (next < today && next >= startOfMonth(today) ? today : next));
          }}
        />
      </div>

      <div className="flex items-center gap-2">
        <h2 className="shrink-0 pl-1 text-[17px] font-bold tabular-nums">
          {formatDateLabel(selectedDate)}
        </h2>
        <div className="ml-auto w-40">
          <Segmented
            label="表示のしかた"
            value={view}
            onChange={setView}
            size="large"
            options={[
              { value: "list", label: "一覧" },
              { value: "rooms", label: "部屋" },
            ]}
          />
        </div>
      </div>

      <DaySwipe onSwipe={(to) => selectDate(addDays(selectedDate, to === "next" ? 1 : -1))}>
        {view === "rooms" ? (
          <DayGrid
            date={selectedDate}
            blocks={dayBlocks}
            currentUserId={currentUserId}
            myGenres={NO_GENRES}
            myNumbers={myNumbers}
            // 過ぎた日と、今日の終わった空きは申請に進ませない
            onOpenFree={(slot, range) => {
              const row = rows.find(
                (r) => r.block.id === slot.id && r.range.endTime === range.endTime,
              );
              if (row) setClaiming({ slot, range: row.range });
            }}
          />
        ) : rows.length === 0 ? (
          <p className={`${groupClass} px-4 py-4 text-center text-[15px] text-[var(--muted)]`}>
            空きはありません
          </p>
        ) : (
          <ul className={groupClass}>
            {rows.map(({ block, range }) => {
              const room = roomById.get(block.roomId);
              return (
                <li key={`${block.id}-${range.startTime}`}>
                  <button
                    type="button"
                    onClick={() => setClaiming({ slot: block, range })}
                    aria-label={`${room?.name ?? "?"} ${range.startTime}〜${range.endTime} を申請する`}
                    className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left"
                  >
                    <span className="flex w-[46px] shrink-0 flex-col items-end text-[14px] leading-[20px] tabular-nums">
                      <span>{range.startTime}</span>
                      <span className="text-[var(--muted)]">{range.endTime}</span>
                    </span>
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#34c759]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-semibold leading-[20px]">
                        {room?.name ?? "?"}
                      </span>
                      {/* 部屋の名前に所在が入っていれば (「スタジオ101(7号館)」) 繰り返さない */}
                      {room && !room.name.includes(room.section) ? (
                        <span className="block truncate text-[14px] leading-[20px] text-[var(--muted)]">
                          {room.section}
                        </span>
                      ) : null}
                    </span>
                    <span aria-hidden className="text-[18px] text-[var(--muted)]">
                      ›
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </DaySwipe>

      {claiming ? (
        <ClaimSheet
          date={selectedDate}
          slot={claiming.slot}
          initialRange={claiming.range}
          numberOnly
          roomBlocks={dayBlocks.filter((block) => block.roomId === claiming.slot.roomId)}
          currentUserId={currentUserId}
          myGenres={NO_GENRES}
          myNumbers={myNumbers}
          onClose={() => setClaiming(null)}
        />
      ) : null}
    </main>
  );
}
