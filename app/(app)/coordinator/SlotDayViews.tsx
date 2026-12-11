"use client";

import { GroupHeader } from "@/components/ui";
import { GENRES, GENRE_COLORS } from "@/lib/constants";
import { slotFaceStyle } from "@/lib/event-style";
import type { AvailabilityLookup } from "@/lib/scheduling/availability";
import { SLOT_STATUS_LABELS, unassignedRanges, type SlotInfo, type TimeRange } from "@/lib/slots";
import { WEEKDAY_LABELS, getWeekday, parseDate } from "@/lib/time";
import type { Room } from "@/lib/constants";
import type { DateString } from "@/lib/types";

import type { ReservationInfo } from "./useMonthReservations";

/**
 * 割り振りの「時間」「場所」の表示 (SPEC.md §6.2 / v1.67。Figma D3・D3b)
 *
 * 日ごとのカードに、左の時刻の目盛りと、コマのブロックを置く。
 * - 時間: 重なるものを横に並べ、ブロックに部屋の名前を書く
 * - 場所: 部屋ごとの列に並べる
 * 割り振っていない時間は点線の「空き」。押すとコマを直す窓を開く。
 */
const HOUR_PX = 52;
/** 来られる人がこれより少ないコマは赤 */
export const FEW_PEOPLE = 5;

interface Item {
  key: string;
  reservation: ReservationInfo;
  roomName: string;
  roomOrder: number;
  start: number;
  end: number;
  slot: SlotInfo | null;
  gap: TimeRange | null;
}

function minutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function dayHeading(date: DateString): string {
  const { month, day } = parseDate(date);
  return `${month}月${day}日(${WEEKDAY_LABELS[getWeekday(date)]})`;
}

/** 来られる人の数 (ジャンルのコマだけ) */
export function slotPeople(
  availability: AvailabilityLookup | null,
  date: string,
  slot: SlotInfo,
): number | null {
  if (!availability || slot.status !== "genre" || slot.genreId === null) return null;
  return availability(date, slot.startTime, slot.endTime, slot.genreId)?.ok ?? null;
}

export function SlotDayViews({
  mode,
  reservations,
  roomById,
  availability,
  disabled,
  onSelectSlot,
  onSelectGap,
}: {
  mode: "time" | "place";
  reservations: ReservationInfo[];
  roomById: Map<number, Room>;
  availability: AvailabilityLookup | null;
  disabled: boolean;
  onSelectSlot: (reservation: ReservationInfo, slot: SlotInfo) => void;
  onSelectGap: (reservation: ReservationInfo, gap: TimeRange) => void;
}) {
  const days = new Map<DateString, Item[]>();
  for (const reservation of reservations) {
    const room = roomById.get(reservation.roomId);
    const base = {
      reservation,
      roomName: room?.name ?? "?",
      roomOrder: room?.sortOrder ?? 999,
    };
    const list = days.get(reservation.date) ?? [];
    for (const slot of reservation.slots) {
      list.push({
        ...base,
        key: slot.id,
        start: minutes(slot.startTime),
        end: minutes(slot.endTime),
        slot,
        gap: null,
      });
    }
    for (const gap of unassignedRanges(reservation, reservation.slots)) {
      list.push({
        ...base,
        key: `${reservation.id}-${gap.startTime}`,
        start: minutes(gap.startTime),
        end: minutes(gap.endTime),
        slot: null,
        gap,
      });
    }
    days.set(reservation.date, list);
  }

  return (
    <div className="space-y-5">
      {[...days.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, items]) => (
          <DayCard
            key={date}
            date={date}
            items={items}
            mode={mode}
            availability={availability}
            disabled={disabled}
            onSelectSlot={onSelectSlot}
            onSelectGap={onSelectGap}
          />
        ))}
    </div>
  );
}

function DayCard({
  date,
  items,
  mode,
  availability,
  disabled,
  onSelectSlot,
  onSelectGap,
}: {
  date: DateString;
  items: Item[];
  mode: "time" | "place";
  availability: AvailabilityLookup | null;
  disabled: boolean;
  onSelectSlot: (reservation: ReservationInfo, slot: SlotInfo) => void;
  onSelectGap: (reservation: ReservationInfo, gap: TimeRange) => void;
}) {
  const first = Math.floor(Math.min(...items.map((i) => i.start)) / 60) * 60;
  const last = Math.ceil(Math.max(...items.map((i) => i.end)) / 60) * 60;
  const hours: number[] = [];
  for (let t = first; t <= last; t += 60) hours.push(t);
  const height = ((last - first) / 60) * HOUR_PX;

  // 列: 場所は部屋ごと、時間は重ならないように詰めた列
  const columns: { label: string | null; items: Item[] }[] = [];
  if (mode === "place") {
    const rooms = [...new Set(items.map((i) => i.roomName))].sort(
      (a, b) =>
        (items.find((i) => i.roomName === a)?.roomOrder ?? 0) -
        (items.find((i) => i.roomName === b)?.roomOrder ?? 0),
    );
    for (const room of rooms) columns.push({ label: room, items: items.filter((i) => i.roomName === room) });
  } else {
    for (const item of [...items].sort((a, b) => a.start - b.start || a.roomOrder - b.roomOrder)) {
      const lane = columns.find((column) => column.items.every((other) => other.end <= item.start || other.start >= item.end));
      if (lane) lane.items.push(item);
      else columns.push({ label: null, items: [item] });
    }
  }

  return (
    <section>
      <GroupHeader>{dayHeading(date)}</GroupHeader>
      <div className="rounded-[20px] bg-[var(--cell)] px-3 pb-3 pt-2">
        {mode === "place" ? (
          <div className="mb-1 flex pl-14 text-center text-[12px] text-[var(--muted)]">
            {columns.map((column) => (
              <span key={column.label} className="min-w-0 flex-1 truncate px-0.5">
                {column.label}
              </span>
            ))}
          </div>
        ) : null}
        <div className="relative" style={{ height: height + 8 }}>
          {hours.map((t) => (
            <div
              key={t}
              className="absolute inset-x-0 flex items-center gap-2"
              style={{ top: ((t - first) / 60) * HOUR_PX }}
              aria-hidden
            >
              <span className="w-12 shrink-0 pl-1 text-right text-[11px] tabular-nums text-[var(--muted)]">
                {String(t / 60).padStart(2, "0")}:00
              </span>
              <span className="h-px flex-1 bg-[var(--separator)]" />
            </div>
          ))}
          <div className="absolute bottom-0 left-14 right-0 top-0 flex gap-1">
            {columns.map((column, index) => (
              <div key={column.label ?? index} className="relative min-w-0 flex-1">
                {column.items.map((item) => (
                  <Block
                    key={item.key}
                    item={item}
                    top={((item.start - first) / 60) * HOUR_PX}
                    height={((item.end - item.start) / 60) * HOUR_PX}
                    showRoom={mode === "time"}
                    people={item.slot ? slotPeople(availability, date, item.slot) : null}
                    disabled={disabled}
                    onClick={() =>
                      item.slot ? onSelectSlot(item.reservation, item.slot) : onSelectGap(item.reservation, item.gap!)
                    }
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Block({
  item,
  top,
  height,
  showRoom,
  people,
  disabled,
  onClick,
}: {
  item: Item;
  top: number;
  height: number;
  showRoom: boolean;
  people: number | null;
  disabled: boolean;
  onClick: () => void;
}) {
  const slot = item.slot;
  const genre = slot?.genreId ? GENRES.find((g) => g.id === slot.genreId) : null;
  const time = `${slot?.startTime.slice(0, 5) ?? item.gap!.startTime.slice(0, 5)}〜${slot?.endTime.slice(0, 5) ?? item.gap!.endTime.slice(0, 5)}`;
  const title = genre ? genre.code : slot ? SLOT_STATUS_LABELS[slot.status] : "空き";
  const few = people !== null && people < FEW_PEOPLE;
  const style = genre
    ? slotFaceStyle(GENRE_COLORS[genre.code].bg, slot!.published)
    : slot
      ? { backgroundColor: "var(--fill)", color: "var(--muted)" }
      : { outline: "1.5px dashed var(--muted)", outlineOffset: "-1.5px", color: "var(--muted)" };

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      data-few={few || undefined}
      className="absolute inset-x-0 flex flex-col gap-px overflow-hidden rounded-[10px] px-2.5 py-1.5 text-left text-[12px] leading-tight active:opacity-70"
      style={{ top: top + 1, height: Math.max(height - 2, 22), ...style }}
      aria-label={`${time} ${title} ${item.roomName}${people !== null ? ` ${people}人` : ""}${slot && !slot.published ? " 下書き" : ""}`}
    >
      {/* 名前と、下書きなら小さく「下書き」(線で見分けるのはやめた。v1.68) */}
      <span className="flex min-w-0 items-baseline gap-1.5">
        <span className="truncate text-[14px] font-semibold">{title}</span>
        {slot && !slot.published ? <span className="shrink-0 text-[11px] opacity-80">下書き</span> : null}
      </span>
      {height >= 44 ? <span className="block truncate tabular-nums opacity-80">{time}</span> : null}
      {showRoom || !slot ? <span className="block truncate opacity-80">{item.roomName}</span> : null}
      {people !== null ? (
        <span className={`mt-0.5 flex items-center gap-1 ${few ? "font-bold text-[var(--danger-fg)]" : "opacity-80"}`}>
          <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            <circle cx="6" cy="5.5" r="2.3" />
            <path d="M2 13c.4-2.2 2-3.4 4-3.4s3.6 1.2 4 3.4M10.5 3.6a2.1 2.1 0 0 1 0 4M12 9.8c1.1.4 1.8 1.4 2 3" />
          </svg>
          {people}人
        </span>
      ) : null}
    </button>
  );
}
