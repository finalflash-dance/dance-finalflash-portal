import { addDays, getWeekday, isValidDateString, startOfMonth } from "@/lib/time";

export const USAGE_LABELS = {
  official: "公式練",
  claim_genre: "ジャンル練",
  claim_number: "ナンバー練",
  legacy: "旧申請",
} as const;

export type UsageKind = keyof typeof USAGE_LABELS;
export type View = "summary" | "matrix" | "timeline";
export interface UsageEntry {
  id: string;
  date: string;
  room_id: number;
  room: string;
  section: string;
  start_time: string;
  end_time: string;
  kind: UsageKind;
  group_name: string | null;
  applicant: string | null;
  note: string | null;
  minutes: number;
}
export interface UsageRoom {
  room_id: number;
  room: string;
  section: string;
  reserved_minutes: number;
  used_minutes: number;
  matching_minutes: number;
}
export interface FacilityHistory {
  entries: UsageEntry[];
  rooms: UsageRoom[];
}

export interface HistoryFilters {
  from: string;
  to: string;
  section: string;
  room: number | null;
  kind: UsageKind | "";
  group: string;
  view: View;
}

type Query = Record<string, string | string[] | undefined>;

export function historyFilters(query: Query, today: string): HistoryFilters {
  const get = (key: string) => typeof query[key] === "string" ? query[key] : "";
  const validDate = (date: string) => isValidDateString(date) && date >= "0001-01-01" && date <= today;
  const from = validDate(get("from")) ? get("from") : startOfMonth(today);
  const last = addDays(from, 92);
  const requestedEnd = validDate(get("to")) && get("to") >= from ? get("to") : today;
  const kind = get("kind");
  const view = get("view");
  const room = Number(get("room"));
  return {
    from,
    to: requestedEnd > last ? last : requestedEnd,
    section: get("section").slice(0, 100),
    room: Number.isInteger(room) && room > 0 && room <= 32767 ? room : null,
    kind: Object.hasOwn(USAGE_LABELS, kind) ? kind as UsageKind : "",
    group: get("group").trim().slice(0, 100),
    view: view === "matrix" || view === "timeline" ? view : "summary",
  };
}

export function groupUsageDays(entries: UsageEntry[]) {
  const days = new Map<string, UsageEntry[]>();
  for (const entry of entries) {
    const day = days.get(entry.date);
    if (day) day.push(entry);
    else days.set(entry.date, [entry]);
  }
  return [...days.entries()];
}

export function historyCsvRows(entries: UsageEntry[]) {
  return entries.map((entry) => [
    entry.date, "日月火水木金土"[getWeekday(entry.date)], entry.section, entry.room,
    entry.start_time.slice(0, 5), entry.end_time.slice(0, 5), entry.minutes,
    USAGE_LABELS[entry.kind], entry.group_name ?? "", entry.applicant ?? "", entry.note ?? "",
  ]);
}
