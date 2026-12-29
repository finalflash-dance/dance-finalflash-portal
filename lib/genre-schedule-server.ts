import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { AttendanceRow } from "@/lib/attendance";
import { type GenreEvent, mergeSameTimeGenreEvents } from "@/lib/events";
import { loadGenreAudience } from "@/lib/genre-audience";
import {
  type AudienceMember,
  type ScheduleItem,
  eventPeople,
  mergeGenerations,
  pickAttendances,
  practicePeople,
  sortSchedule,
} from "@/lib/genre-schedule";
import { isMissingRelation } from "@/lib/schema-errors";
import { type ShowcasePerson, loadShowcaseChoreographers, withChoreographers } from "@/lib/showcases";
import { selectAll } from "@/lib/supabase/select-all";
import { normalizeTime } from "@/lib/time";
import type { AttendanceStatus, DateString, EventAnswerStatus } from "@/lib/types";

/** `.in()` に渡す id の数。URL が長くなりすぎないように分ける */
const ID_CHUNK = 100;

/**
 * 1つのジャンルの練習とイベントを、出欠と一緒に読む (SPEC.md §8.18 / v1.96)
 *
 * **service role で呼ぶ** (RLS が効かない) ので、返す範囲の条件をすべてここに書く:
 *   - 公式練・空き申請は公開済みのコマだけ
 *   - そのジャンルのものだけ。ナンバー練はメンバー以外に見せないので読まない
 *   - 出欠は、その練習の対象の現役だけ (loadGenreAudience。画面の出欠の窓と同じ)
 */
export async function loadGenreSchedule(
  admin: SupabaseClient,
  genre: { id: number; code: string },
  from: DateString,
  to: DateString,
): Promise<ScheduleItem[]> {
  const [slots, studios, claims, events] = await Promise.all([
    loadSlots(admin, genre, from, to),
    loadStudios(admin, genre, from, to),
    loadClaims(admin, genre, from, to),
    loadEvents(admin, from, to),
  ]);

  const [slotRows, studioRows, claimRows, answerRows] = await Promise.all([
    loadAttendances(admin, "slot_id", slots.flatMap((s) => s.sourceIds)),
    loadAttendances(admin, "genre_practice_id", studios.flatMap((s) => s.sourceIds)),
    loadAttendances(admin, "claim_id", claims.flatMap((s) => s.sourceIds)),
    loadEventAnswers(admin, events.flatMap((s) => s.sourceIds)),
  ]);
  const attendances = [...slotRows, ...studioRows, ...claimRows];

  // 同じ日・同じ対象期の名簿は1回だけ引く
  const audiences = new Map<string, Promise<AudienceMember[]>>();
  const audienceOf = (generations: number[] | null, date: DateString) => {
    const key = `${date}|${generations?.join(",") ?? "*"}`;
    let found = audiences.get(key);
    if (!found) {
      found = loadGenreAudience(admin, genre.id, generations, date).then((result) => {
        if (result.error) throw new Error(result.error);
        return result.people;
      });
      audiences.set(key, found);
    }
    return found;
  };

  // ほかのジャンルから入ったコレオも、その枠の練習の対象に入れる (§3.10)
  const choreographers = new Map<string, Promise<ShowcasePerson[]>>();
  const choreographersOf = (showcaseId: string | null | undefined) => {
    if (!showcaseId) return Promise.resolve([]);
    let found = choreographers.get(showcaseId);
    if (!found) {
      found = loadShowcaseChoreographers(admin, showcaseId).then((result) => {
        if (result.error) throw new Error(result.error.message);
        return result.people;
      });
      choreographers.set(showcaseId, found);
    }
    return found;
  };

  const items = await Promise.all(
    [...slots, ...studios, ...claims, ...events].map(async ({ sourceIds, generations, showcaseId, ...item }) => {
      const audience = withChoreographers(
        await audienceOf(generations, item.date),
        await choreographersOf(showcaseId),
      );
      return {
        ...item,
        people:
          item.kind === "event"
            ? eventPeople(
                audience,
                answerRows.filter((row) => row.eventId === sourceIds[0]),
              )
            : practicePeople(audience, pickAttendances(attendances, sourceIds), item.date),
      };
    }),
  );
  return sortSchedule(items);
}

/** 出欠を付ける前の予定 */
type Draft = Omit<ScheduleItem, "people"> & {
  /** 出欠の行を引く元の id。先頭が代表 */
  sourceIds: string[];
  generations: number[] | null;
  /** ショーケースの枠 (0045 の列が無い DB では undefined) */
  showcaseId?: string | null;
};

async function loadSlots(
  admin: SupabaseClient,
  genre: { id: number; code: string },
  from: DateString,
  to: DateString,
): Promise<Draft[]> {
  const { data, error } = await selectAll((rowFrom, rowTo) =>
    admin
      .from("slots")
      .select("id, date, start_time, end_time, target_generations, rooms(name, sort_order)")
      .eq("published", true)
      .eq("status", "genre")
      .eq("genre_id", genre.id)
      .gte("date", from)
      .lte("date", to)
      .order("date")
      .order("start_time")
      .order("id")
      .range(rowFrom, rowTo),
  );
  if (error) throw new Error(`slots: ${error.message}`);

  const rows = data as unknown as {
    id: string;
    date: DateString;
    start_time: string;
    end_time: string;
    target_generations: number[] | null;
    rooms: { name: string; sort_order: number } | null;
  }[];
  const generations = new Map(rows.map((row) => [row.id, row.target_generations]));

  const entries: GenreEvent[] = rows.map((row) => ({
    roomSortOrder: row.rooms?.sort_order ?? 0,
    event: {
      kind: "genre",
      sourceId: row.id,
      sourceIds: [row.id],
      date: row.date,
      startTime: normalizeTime(row.start_time),
      endTime: normalizeTime(row.end_time),
      title: `${genre.code} 公式練`,
      location: row.rooms?.name ?? "",
      numberId: null,
      genreCode: genre.code,
    },
  }));

  return mergeSameTimeGenreEvents(entries).map((event) => ({
    ids: event.sourceIds.map((id) => `slot:${id}`),
    sourceIds: event.sourceIds,
    generations: mergeGenerations(event.sourceIds.map((id) => generations.get(id) ?? null)),
    kind: "official",
    title: event.title,
    date: event.date,
    endDate: null,
    startTime: event.startTime,
    endTime: event.endTime,
    place: event.location,
  }));
}

async function loadStudios(
  admin: SupabaseClient,
  genre: { id: number; code: string },
  from: DateString,
  to: DateString,
): Promise<Draft[]> {
  const { data, error } = await admin
    .from("genre_practices")
    // showcase_id は 0045 から。列を名指しすると無い DB で読めなくなるので全部読む
    .select("*")
    .eq("genre_id", genre.id)
    .gte("date", from)
    .lte("date", to);
  if (error) throw new Error(`genre_practices: ${error.message}`);

  return (
    (data ?? []) as {
      id: string;
      date: DateString;
      start_time: string;
      end_time: string;
      place: string;
      target_generations: number[] | null;
      showcase_id?: string | null;
    }[]
  ).map((row) => ({
    ids: [`studio:${row.id}`],
    sourceIds: [row.id],
    showcaseId: row.showcase_id,
    generations: row.target_generations,
    kind: "studio",
    title: `${genre.code}スタ練`,
    date: row.date,
    endDate: null,
    startTime: normalizeTime(row.start_time),
    endTime: normalizeTime(row.end_time),
    place: row.place,
  }));
}

/** 空き申請のうちジャンル練だけ。時刻はコマでなく申請したもの (§6.4-2) */
async function loadClaims(
  admin: SupabaseClient,
  genre: { id: number; code: string },
  from: DateString,
  to: DateString,
): Promise<Draft[]> {
  const { data, error } = await selectAll((rowFrom, rowTo) =>
    admin
      .from("claims")
      .select("*, slots!inner(date, published, rooms(name))")
      .eq("usage_type", "genre")
      .eq("genre_id", genre.id)
      .eq("slots.published", true)
      .gte("slots.date", from)
      .lte("slots.date", to)
      .order("id")
      .range(rowFrom, rowTo),
  );
  if (error) throw new Error(`claims: ${error.message}`);

  return (
    data as unknown as {
      id: string;
      start_time: string;
      end_time: string;
      showcase_id?: string | null;
      slots: { date: DateString; rooms: { name: string } | null };
    }[]
  ).map((row) => ({
    ids: [`claim:${row.id}`],
    sourceIds: [row.id],
    showcaseId: row.showcase_id,
    generations: null,
    kind: "claim",
    title: `${genre.code}練(空き申請)`,
    date: row.slots.date,
    endDate: null,
    startTime: normalizeTime(row.start_time),
    endTime: normalizeTime(row.end_time),
    place: row.slots.rooms?.name ?? "",
  }));
}

/** サークルイベント。合宿のように期間が少しでも掛かるものを読む (§6.7.1) */
async function loadEvents(
  admin: SupabaseClient,
  from: DateString,
  to: DateString,
): Promise<Draft[]> {
  const { data, error } = await admin
    .from("circle_events")
    .select("id, title, date, end_date, start_time, end_time, place")
    .lte("date", to)
    .gte("end_date", from);
  if (error) throw new Error(`circle_events: ${error.message}`);

  return (
    (data ?? []) as {
      id: string;
      title: string;
      date: DateString;
      end_date: DateString;
      start_time: string | null;
      end_time: string | null;
      place: string;
    }[]
  ).map((row) => {
    const timed = row.start_time !== null && row.end_time !== null;
    return {
      ids: [`event:${row.id}`],
      sourceIds: [row.id],
      generations: null,
      kind: "event",
      title: row.title,
      date: row.date,
      endDate: row.end_date > row.date ? row.end_date : null,
      startTime: timed ? normalizeTime(row.start_time!) : null,
      endTime: timed ? normalizeTime(row.end_time!) : null,
      place: row.place,
    };
  });
}

/** 理由は引かない (§8.18) */
async function loadAttendances(
  admin: SupabaseClient,
  key: "slot_id" | "genre_practice_id" | "claim_id",
  ids: string[],
): Promise<(AttendanceRow & { sourceId: string })[]> {
  const chunks = await Promise.all(
    chunk(ids).map((part) =>
      selectAll((rowFrom, rowTo) =>
        admin
          .from("attendances")
          .select(`user_id, status, time_value, ${key}`)
          .in(key, part)
          .order("id")
          .range(rowFrom, rowTo),
      ),
    ),
  );
  return chunks.flatMap(({ data, error }) => {
    if (error) throw new Error(`attendances: ${error.message}`);
    return (
      data as unknown as ({
        user_id: string;
        status: AttendanceStatus;
        time_value: string | null;
      } & Record<string, string>)[]
    ).map((row) => ({
      sourceId: row[key],
      userId: row.user_id,
      status: row.status,
      timeValue: row.time_value ? normalizeTime(row.time_value) : null,
    }));
  });
}

async function loadEventAnswers(
  admin: SupabaseClient,
  ids: string[],
): Promise<{ eventId: string; userId: string; status: EventAnswerStatus }[]> {
  const chunks = await Promise.all(
    chunk(ids).map((part) =>
      selectAll((rowFrom, rowTo) =>
        admin
          .from("circle_event_answers")
          .select("event_id, user_id, status")
          .in("event_id", part)
          .order("event_id")
          .order("user_id")
          .range(rowFrom, rowTo),
      ),
    ),
  );
  return chunks.flatMap(({ data, error }) => {
    // 0043 の表が無い DB では、だれも答えていないのと同じ
    if (isMissingRelation(error)) return [];
    if (error) throw new Error(`circle_event_answers: ${error.message}`);
    return (
      data as unknown as { event_id: string; user_id: string; status: EventAnswerStatus }[]
    ).map((row) => ({ eventId: row.event_id, userId: row.user_id, status: row.status }));
  });
}

function chunk(ids: string[]): string[][] {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) parts.push(ids.slice(i, i + ID_CHUNK));
  return parts;
}
