import { HistoryClient } from "../../history/HistoryClient";

import { ROOMS } from "@/lib/constants";
import { historyFilters, type UsageEntry } from "@/lib/facility-history";
import { addDays, todayInTokyo } from "@/lib/time";

export default async function DemoHistoryPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const today = todayInTokyo();
  const filters = historyFilters(await searchParams, today);
  const usage = [
    { room: ROOMS[0], kind: "official", group: "BREAK", time: "17:00", end: "18:30", minutes: 90, offset: 0 },
    { room: ROOMS[1], kind: "claim_genre", group: "LOCK", time: "18:30", end: "19:10", minutes: 40, offset: 0 },
    { room: ROOMS[1], kind: "claim_number", group: "ナンバー練", time: "17:20", end: "18:20", minutes: 60, offset: 1 },
    { room: ROOMS[4], kind: "legacy", group: "旧申請", time: "18:00", end: "18:50", minutes: 50, offset: 2 },
  ] as const;
  const all: UsageEntry[] = usage.map((entry, index) => ({
    id: String(index),
    date: addDays(filters.to, -entry.offset),
    section: entry.room.section,
    room_id: entry.room.id,
    room: entry.room.name,
    kind: entry.kind,
    group_name: entry.group,
    start_time: entry.time,
    end_time: entry.end,
    minutes: entry.minutes,
    applicant: null,
    note: null,
  })).filter((entry) => entry.date >= filters.from &&
    (!filters.section || entry.section === filters.section) && (!filters.room || entry.room_id === filters.room));
  const entries = all.filter((entry) => (!filters.kind || entry.kind === filters.kind) &&
    (!filters.group || (entry.group_name ?? "").toLowerCase().includes(filters.group.toLowerCase())));
  const rooms = ROOMS.filter((room) => all.some((entry) => entry.room_id === room.id)).map((room) => ({
    room_id: room.id, room: room.name, section: room.section,
    reserved_minutes: 240,
    used_minutes: all.filter((entry) => entry.room_id === room.id).reduce((total, entry) => total + entry.minutes, 0),
    matching_minutes: entries.filter((entry) => entry.room_id === room.id).reduce((total, entry) => total + entry.minutes, 0),
  }));
  return <HistoryClient key={JSON.stringify(filters)} today={today} filters={filters} rooms={ROOMS} data={{ entries, rooms }} error={null} path="/demo/history" />;
}
