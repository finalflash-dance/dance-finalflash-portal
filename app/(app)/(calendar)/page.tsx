import { redirect } from "next/navigation";

import type { DayBlock } from "@/components/DayGrid";
import { SetupNotice } from "@/components/SetupNotice";
import { canUseCoordinator } from "@/lib/auth/guard";
import { getCurrentProfile } from "@/lib/auth/session";
import {
  claimVisibleNote,
  type ClaimGenreOption,
} from "@/lib/claims";
import { GENRE_BY_ID, isActiveMember } from "@/lib/constants";
import { hasSupabaseEnv } from "@/lib/env";
import { getMyEvents, getMyGenreIds } from "@/lib/events";
import { isMissingRelation } from "@/lib/schema-errors";
import { getMyRound } from "@/lib/scheduling/live";
import { selectAll } from "@/lib/supabase/select-all";
import { createClient } from "@/lib/supabase/server";
import {
  addDays,
  addMonths,
  endOfMonth,
  normalizeTime,
  startOfMonth,
  todayInTokyo,
} from "@/lib/time";
import type { ClaimUsageType, DateString, MyEvent, SlotStatus } from "@/lib/types";
import { UPCOMING_EVENT_DAYS, sortUpcomingEvents, type UpcomingEvent } from "@/lib/upcoming-events";

import { CalendarHome, type KeysSummary, type UpcomingDeadline } from "./CalendarHome";

/**
 * ホーム (SPEC.md §6.7.13 / v1.31)
 *
 * **開いてすぐ見たいものだけ**を置く: 近い締切 / 今日空いている部屋 /
 * 鍵まわりの入口 / 1週間の帯 + 選んだ日の予定 (開いた直後は今日)。鍵のボードは /keys、お知らせはベルへ移した。
 *
 * 週の帯は横に滑らせて前後の週へ行けるので、**表示中の月の前後1か月ぶん**をまとめて取る。
 * その外へ滑らせたら、その日付でページごと読み直す (CalendarHome)。
 * 日付の選択はクライアントで完結する (§13.1)。
 */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
/** 「近い締切」に並べる範囲 (§6.7.2) */
const UPCOMING_DEADLINE_DAYS = 14;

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

type SlotRow = {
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

const SLOT_COLUMNS_V2 =
  "id, date, start_time, end_time, room_id, status, genre_id, target_generations, note," +
  " claims(id, user_id, start_time, end_time, purpose, usage_type, genre_id, number_id, numbers(name), profiles(username))";

const SLOT_COLUMNS_V1 =
  "id, date, start_time, end_time, room_id, status, genre_id, target_generations, note," +
  " claims(id, user_id, start_time, end_time, purpose, profiles(username))";

/** 公開済みのコマを [from, to] で全部読む。月ごとに並行で、各月は1000行ごとに読み足す */
async function readPublishedSlots(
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

async function readTodaySlots(
  supabase: Awaited<ReturnType<typeof createClient>>,
  today: DateString,
) {
  const v2 = await supabase
    .from("slots")
    .select(SLOT_COLUMNS_V2)
    .eq("published", true)
    .eq("date", today);
  if (isMissingRelation(v2.error)) {
    return supabase
      .from("slots")
      .select(SLOT_COLUMNS_V1)
      .eq("published", true)
      .eq("date", today);
  }
  return v2;
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  if (!hasSupabaseEnv()) {
    return <SetupNotice />;
  }

  const profile = await getCurrentProfile();
  if (!profile) {
    redirect("/login");
  }

  const { date } = await searchParams;
  const today = todayInTokyo();
  const selectedDate: DateString =
    date && DATE_PATTERN.test(date) ? date : today;
  // 選んだ日の前後2か月 (v1.35)。端に近づいたら画面側がその日を中心に読み直す
  const rangeStart = startOfMonth(addMonths(selectedDate, -2));
  const rangeEnd = endOfMonth(addMonths(selectedDate, 2));
  const todayInRange = today >= rangeStart && today <= rangeEnd;

  const isOb = profile.role === "ob";
  const isAdmin = profile.role === "admin";
  const supabase = await createClient();
  // OB は全体の練習・鍵・締切を持たない (§3.6)。空の結果で埋めて形だけ揃える
  const none = Promise.resolve({ data: [] as unknown[], error: null });

  const [
    events,
    numberResult,
    genreIds,
    rangeSlotsResult,
    todaySlotsResult,
    roomStatusResult,
    keyHolderResult,
    deadlineResult,
    upcomingEventResult,
  ] = await Promise.all([
    getMyEvents(supabase, profile, rangeStart, rangeEnd),
    // 所属ナンバー (絞り込みと色の割り当て)。**user_id で必ず絞る** (§6.4 / v1.12)
    supabase
      .from("number_members")
      .select("numbers(id, name)")
      .eq("user_id", profile.user_id),
    isOb ? Promise.resolve([]) : getMyGenreIds(supabase, profile),
    // **月ごとに分けて並行で読み、それぞれ1000行ごとに読み足す** (v1.50.2)。
    // 5か月ぶんを1回で読むと、Supabase の1000行の上限で黙って欠けていた
    isOb ? Promise.resolve({ data: [] as unknown[], error: null, v2: false }) : readPublishedSlots(supabase, rangeStart, rangeEnd),
    // 「今日空いている部屋」は常に今日。範囲に今日が入っていれば取らない
    isOb || todayInRange ? none : readTodaySlots(supabase, today),
    // 鍵の入口に出す要約だけ (開いている部屋の数)。ボード本体は /keys
    isOb
      ? none
      : supabase
          .from("room_status")
          .select("room_id, is_unlocked, date")
          .in("date", [addDays(today, -1), today]),
    isOb
      ? none
      : supabase
          .from("club_key_holders")
          .select("profiles(username)")
          .order("taken_at", { ascending: false })
          .limit(1),
    isOb
      ? none
      : supabase
          .from("deadlines")
          .select("id, title, due_date, due_time, url, important, note")
          .gte("due_date", today)
          .lte("due_date", addDays(today, UPCOMING_DEADLINE_DAYS))
          .order("due_date", { ascending: true }),
    // 近いイベント (v1.76)。今日まだ終わっていないものから60日先まで。
    // OB は縦イベなど「OB/OGにも見せる」ものだけ (RLS でも絞られるが、クエリでも明示する。§6.7.1)
    (() => {
      let query = supabase
        .from("circle_events")
        .select("id, title, date, end_date, start_time, end_time, place, note")
        .gte("end_date", today)
        .lte("date", addDays(today, UPCOMING_EVENT_DAYS))
        .order("date", { ascending: true });
      if (isOb) query = query.eq("show_to_ob", true);
      return query;
    })(),
  ]);

  const numbers = (
    (numberResult.data ?? []) as unknown as {
      numbers: { id: string; name: string } | null;
    }[]
  )
    .map((row) => row.numbers)
    .filter((number): number is { id: string; name: string } => number !== null);

  // 3役だけ (v1.68)。参加していない進行中のナンバーと、その練習 (範囲内)。
  // ホームの絞り込みで選んだぶんだけ出す。RLS 0033 で 3役は全件読める
  const { otherNumbers, otherNumberEvents } =
    isAdmin && !isOb
      ? await loadOtherNumbers(
          supabase,
          new Set(numbers.map((n) => n.id)),
          today,
          addDays(rangeStart, -1),
          rangeEnd,
        )
      : { otherNumbers: [], otherNumberEvents: [] };

  const snapshotMap = new Map<string, string>();
  if (isAdmin && !isOb && rangeSlotsResult.v2) {
    const snapRes = await selectAll((rowFrom, rowTo) =>
      supabase
        .from("claim_number_snapshots")
        .select("claim_id, number_name")
        .order("claim_id")
        .range(rowFrom, rowTo),
    );
    if (!snapRes.error) {
      for (const row of snapRes.data as { claim_id: string; number_name: string }[]) {
        snapshotMap.set(row.claim_id, row.number_name);
      }
    }
  }

  const blocksByDate = toBlocksByDate(
    [
      ...((rangeSlotsResult.data ?? []) as SlotRow[]),
      ...((todaySlotsResult.data ?? []) as SlotRow[]),
    ],
    {
      currentUserId: profile.user_id,
      isAdmin,
      myGenreIdSet: new Set(genreIds),
      myNumberIdSet: new Set(numbers.map((n) => n.id)),
      snapshotMap,
    },
  );

  const myGenres: ClaimGenreOption[] = genreIds.flatMap((id) => {
    const g = GENRE_BY_ID.get(id);
    return g ? [{ id: g.id, code: g.code }] : [];
  });

  const upcomingDeadlines: UpcomingDeadline[] = (
    (deadlineResult.data ?? []) as {
      id: string;
      title: string;
      due_date: DateString;
      due_time: string | null;
      url: string | null;
      important: boolean;
      note: string | null;
    }[]
  ).map((row) => ({
    id: row.id,
    title: row.title,
    dueDate: row.due_date,
    dueTime: row.due_time ? normalizeTime(row.due_time) : null,
    url: row.url,
    important: row.important,
    note: row.note,
  }));

  // 0020 を流していない DB では表が無い (v1.49)。そのときは欄を出さないだけ
  const upcomingEvents: UpcomingEvent[] = isMissingRelation(upcomingEventResult.error)
    ? []
    : sortUpcomingEvents(
        (
          (upcomingEventResult.data ?? []) as {
            id: string;
            title: string;
            date: DateString;
            end_date: DateString;
            start_time: string | null;
            end_time: string | null;
            place: string;
            note: string | null;
          }[]
        ).map((row) => ({
          id: row.id,
          title: row.title,
          date: row.date,
          endDate: row.end_date,
          startTime: row.start_time ? normalizeTime(row.start_time) : null,
          endTime: row.end_time ? normalizeTime(row.end_time) : null,
          place: row.place,
          note: row.note,
        })),
      );

  const keysSummary: KeysSummary | null = isOb
    ? null
    : {
        // 今日開いている部屋と、前日から開いたままの部屋 (v1.50.4。§6.1.1)
        unlocked: (() => {
          const rows = (roomStatusResult.data ?? []) as {
            room_id: number;
            is_unlocked: boolean;
            date: DateString;
          }[];
          const todayRows = rows.filter((row) => row.date === today);
          const todayIds = todayRows.map((row) => row.room_id);
          return (
            todayRows.filter((row) => row.is_unlocked).length +
            rows.filter(
              (row) => row.date !== today && row.is_unlocked && !todayIds.includes(row.room_id),
            ).length
          );
        })(),
        holder:
          (
            (keyHolderResult.data ?? []) as unknown as {
              profiles: { username: string } | null;
            }[]
          )[0]?.profiles?.username ?? null,
      };

  // 締切の表が無い DB (0020 の前。v1.49) では締切の欄を出さないだけにする
  const error =
    rangeSlotsResult.error ??
    todaySlotsResult.error ??
    (isMissingRelation(deadlineResult.error) ? null : deadlineResult.error);

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-2">
      <h1 className="sr-only">ホーム</h1>

      {error ? (
        <p
          role="alert"
          className="rounded-lg bg-[var(--danger-bg)] px-3 py-2 text-[15px] text-[var(--danger-fg)]"
        >
          予定の取得に失敗しました: {error.message}
        </p>
      ) : null}

      {/*
        key を渡して、サーバーが別の日付を返したときに作り直す。
        読み込み範囲の外へ滑らせて読み直したときに、古い state が残らないように
      */}
      <CalendarHome
        key={selectedDate}
        // 日程調整の回 (デモ環境で試せる。§6.8.4 / v1.35)。OB には出さない
        scheduleRound={isActiveMember(profile.role) ? await getMyRound(today, profile.user_id) : null}
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        initialDate={selectedDate}
        today={today}
        events={events}
        blocksByDate={blocksByDate}
        numbers={numbers}
        myGenres={myGenres}
        genreCodes={genreIds.flatMap((id) => {
          const code = GENRE_BY_ID.get(id)?.code;
          return code ? [code as string] : [];
        })}
        isOb={isOb}
        currentUserId={profile.user_id}
        upcomingDeadlines={upcomingDeadlines}
        upcomingEvents={upcomingEvents}
        keysSummary={keysSummary}
        staffHref={canUseCoordinator(profile) ? "/staff" : null}
        otherNumbers={otherNumbers}
        otherNumberEvents={otherNumberEvents}
      />
    </main>
  );
}

/** コマを日付ごとにまとめる。クライアントは選んだ日で引くだけで済む */
function toBlocksByDate(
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
          usageType: "legacy",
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

/**
 * 3役のホームの絞り込みに出す、参加していない進行中のナンバーとその練習 (SPEC.md §6.7.13 / v1.68)。
 * 本番の日が過ぎたナンバーは出さない (本番の日の列 0038 が無い DB では全部出す)。
 * 読めなくてもホームは出し続ける (空で返す)
 */
async function loadOtherNumbers(
  supabase: Awaited<ReturnType<typeof createClient>>,
  mine: Set<string>,
  today: DateString,
  from: DateString,
  to: DateString,
): Promise<{ otherNumbers: { id: string; name: string }[]; otherNumberEvents: MyEvent[] }> {
  let numbersResult = await supabase
    .from("numbers")
    .select("id, name, performance_date")
    .order("created_at");
  if (numbersResult.error && isMissingRelation(numbersResult.error)) {
    numbersResult = (await supabase.from("numbers").select("id, name").order("created_at")) as typeof numbersResult;
  }
  if (numbersResult.error) return { otherNumbers: [], otherNumberEvents: [] };
  const otherNumbers = (
    (numbersResult.data ?? []) as { id: string; name: string; performance_date?: string | null }[]
  )
    .filter((row) => !mine.has(row.id))
    .filter((row) => !row.performance_date || row.performance_date >= today)
    .map((row) => ({ id: row.id, name: row.name }));
  if (otherNumbers.length === 0) return { otherNumbers, otherNumberEvents: [] };

  const nameById = new Map(otherNumbers.map((n) => [n.id, n.name]));
  const { data, error } = await supabase
    .from("number_events")
    .select("id, number_id, date, start_time, end_time, place, note")
    .in("number_id", [...nameById.keys()])
    .gte("date", from)
    .lte("date", to);
  if (error) return { otherNumbers, otherNumberEvents: [] };
  const otherNumberEvents: MyEvent[] = (
    (data ?? []) as {
      id: string;
      number_id: string;
      date: DateString;
      start_time: string;
      end_time: string;
      place: string;
      note: string | null;
    }[]
  ).map((row) => ({
    kind: "number",
    sourceId: row.id,
    sourceIds: [row.id],
    date: row.date,
    startTime: normalizeTime(row.start_time),
    endTime: normalizeTime(row.end_time),
    title: nameById.get(row.number_id) ?? "ナンバー練",
    location: row.place,
    numberId: row.number_id,
    genreCode: null,
    note: row.note,
  }));
  return { otherNumbers, otherNumberEvents };
}
