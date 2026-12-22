import { addDays, getWeekday, isValidDateString, startOfMonth } from "@/lib/time";

export const USAGE_LABELS = {
  official: "公式練",
  claim_genre: "ジャンル練",
  claim_number: "ナンバー練",
  claim_battle: "バトル",
  claim_session: "セッション会",
  legacy: "旧申請",
} as const;

export type UsageKind = keyof typeof USAGE_LABELS;
/** usage = ジャンル・ナンバーの使用記録 (v1.65 の既定) */
export type View = "usage" | "summary" | "matrix" | "timeline";
/** 使用記録で見る側 */
export type UsageSide = "genre" | "number" | "event";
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
  side: UsageSide;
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
  const side = get("side");
  const room = Number(get("room"));
  return {
    from,
    to: requestedEnd > last ? last : requestedEnd,
    section: get("section").slice(0, 100),
    room: Number.isInteger(room) && room > 0 && room <= 32767 ? room : null,
    kind: Object.hasOwn(USAGE_LABELS, kind) ? kind as UsageKind : "",
    group: get("group").trim().slice(0, 100),
    view: view === "summary" || view === "matrix" || view === "timeline" ? view : "usage",
    side: side === "number" || side === "event" ? side : "genre",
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

/** 使用記録の側に入る区分。旧申請は団体が分からないので入れない (v1.65) */
export function usageSideOf(kind: UsageKind): UsageSide | null {
  if (kind === "official" || kind === "claim_genre") return "genre";
  if (kind === "claim_number") return "number";
  if (kind === "claim_battle" || kind === "claim_session") return "event";
  return null;
}

export interface UsageGroupTotal {
  name: string;
  count: number;
  minutes: number;
}

export interface UsageDayRow {
  key: string;
  name: string;
  start_time: string;
  end_time: string;
  rooms: string[];
}

/** 団体ごとの回数と時間。多い順 (v1.65) */
export function usageTotals(entries: UsageEntry[], side: UsageSide): UsageGroupTotal[] {
  const totals = new Map<string, UsageGroupTotal>();
  for (const entry of entries) {
    if (usageSideOf(entry.kind) !== side) continue;
    const name = usageName(entry);
    const total = totals.get(name) ?? { name, count: 0, minutes: 0 };
    total.count += 1;
    total.minutes += entry.minutes;
    totals.set(name, total);
  }
  return [...totals.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "ja"));
}

/**
 * 日ごとの一覧。新しい日が上。同じ日・同じ団体・同じ時間の部屋は1行にまとめる
 * (公式練は1つの練習が複数の部屋に分かれていることが多い)
 */
export function usageDays(entries: UsageEntry[], side: UsageSide): [string, UsageDayRow[]][] {
  const days = new Map<string, Map<string, UsageDayRow>>();
  for (const entry of entries) {
    if (usageSideOf(entry.kind) !== side) continue;
    const name = usageName(entry);
    const key = `${name}|${entry.start_time}|${entry.end_time}`;
    const day = days.get(entry.date) ?? new Map<string, UsageDayRow>();
    const row = day.get(key) ?? { key, name, start_time: entry.start_time, end_time: entry.end_time, rooms: [] };
    if (!row.rooms.includes(entry.room)) row.rooms.push(entry.room);
    day.set(key, row);
    days.set(entry.date, day);
  }
  return [...days.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, rows]) => [
      date,
      [...rows.values()].sort((a, b) => a.start_time.localeCompare(b.start_time) || a.name.localeCompare(b.name, "ja")),
    ]);
}

function usageName(entry: UsageEntry): string {
  return entry.group_name ?? USAGE_LABELS[entry.kind];
}
