import { GENRES, GENRE_BY_ID } from "@/lib/constants";
import { isMissingRelation } from "@/lib/schema-errors";
import type { ShowcasePerson } from "@/lib/showcases";
import { addDays, daysBetween, formatAsTokyoDate } from "@/lib/time";
import type { DateString } from "@/lib/types";

/**
 * ジャンルショーケースを出す行事と、コレオの再設定のリマインド (SPEC.md §3.10 / v1.97)
 *
 * 行事は毎年この順で回る。並びがそのまま「次の行事」になる
 */
export const SHOWCASE_EVENT_KINDS = [
  { kind: "freshman", label: "フレパ" },
  { kind: "festival", label: "大祭" },
  { kind: "christmas", label: "クリパ" },
  { kind: "farewell", label: "追いコン" },
] as const;

export type ShowcaseEventKind = (typeof SHOWCASE_EVENT_KINDS)[number]["kind"];

export interface ShowcaseEvent {
  id: string;
  kind: ShowcaseEventKind;
  performanceDate: DateString;
  /** 登録した日。終わった行事がまだ無いときだけ、リマインドの起点にする */
  createdOn: DateString;
  genres: { genreId: number; skipped: boolean; choreographers: ShowcasePerson[] }[];
}

export function showcaseEventLabel(kind: ShowcaseEventKind): string {
  return SHOWCASE_EVENT_KINDS.find((item) => item.kind === kind)?.label ?? kind;
}

/** 枠の名前。「追いコン BREAK」 */
export function showcaseName(kind: ShowcaseEventKind, genreId: number): string {
  return `${showcaseEventLabel(kind)} ${GENRE_BY_ID.get(genreId)?.code ?? "?"}`;
}

/** コレオがいなくて「出ない」でもないジャンル */
export function undecidedGenreIds(event: ShowcaseEvent | null): number[] {
  return GENRES.filter((genre) => {
    const entry = event?.genres.find((item) => item.genreId === genre.id);
    return !entry || (!entry.skipped && entry.choreographers.length === 0);
  }).map((genre) => genre.id);
}

function kindAfter(kind: ShowcaseEventKind): ShowcaseEventKind {
  const index = SHOWCASE_EVENT_KINDS.findIndex((item) => item.kind === kind);
  return SHOWCASE_EVENT_KINDS[(index + 1) % SHOWCASE_EVENT_KINDS.length].kind;
}

const byDate = (a: ShowcaseEvent, b: ShowcaseEvent) =>
  a.performanceDate.localeCompare(b.performanceDate);

const nearestAhead = (events: readonly ShowcaseEvent[], today: DateString) =>
  events.filter((event) => event.performanceDate >= today).sort(byDate)[0];

const lastFinished = (events: readonly ShowcaseEvent[], today: DateString) =>
  events.filter((event) => event.performanceDate < today).sort(byDate).at(-1);

/** 管理画面の一覧。4つの行事を次に来る順に、これからの登録 (無ければ null) と並べる */
export function upcomingShowcaseEvents(
  events: readonly ShowcaseEvent[],
  today: DateString,
): { kind: ShowcaseEventKind; event: ShowcaseEvent | null }[] {
  const last = lastFinished(events, today);
  let kind = nearestAhead(events, today)?.kind ?? (last ? kindAfter(last.kind) : "freshman");
  return SHOWCASE_EVENT_KINDS.map(() => {
    const row = {
      kind,
      event: nearestAhead(events.filter((event) => event.kind === kind), today) ?? null,
    };
    kind = kindAfter(kind);
    return row;
  });
}

export interface ChoreoReminder {
  kind: ShowcaseEventKind;
  /** まだコレオが決まっていないジャンル */
  genreIds: number[];
  /** 数え始める日 (前の行事の翌日) */
  since: DateString;
}

/** その日に、コレオの再設定を待っている行事。無ければ null */
export function choreoReminder(
  events: readonly ShowcaseEvent[],
  today: DateString,
): ChoreoReminder | null {
  const last = lastFinished(events, today);
  const next = nearestAhead(events, today);
  if (!last && !next) return null;
  const genreIds = undecidedGenreIds(next ?? null);
  if (genreIds.length === 0) return null;
  return {
    kind: next?.kind ?? kindAfter(last!.kind),
    genreIds,
    since: last ? addDays(last.performanceDate, 1) : next!.createdOn,
  };
}

const REMINDER_INTERVAL_DAYS = 7;

/** 何週目か。起動時の窓を1週に1回だけ出すための印に使う */
export function choreoReminderWeek(reminder: ChoreoReminder, today: DateString): string {
  const week = Math.floor(daysBetween(reminder.since, today) / REMINDER_INTERVAL_DAYS);
  return `${reminder.since}:${week}`;
}

/** 朝の通知。知らせる日 (数え始めた日から7日ごと) でなければ null */
export function buildChoreoNotification(
  events: readonly ShowcaseEvent[],
  today: DateString,
): { title: string; body: string; tag: string } | null {
  const reminder = choreoReminder(events, today);
  if (!reminder || daysBetween(reminder.since, today) % REMINDER_INTERVAL_DAYS !== 0) return null;
  return {
    title: "コレオの再設定",
    body: `${showcaseEventLabel(reminder.kind)}のコレオを決めてください(あと${reminder.genreIds.length}ジャンル)`,
    tag: `choreo-${today}`,
  };
}

/** コレオの欄を開く先 */
export const CHOREO_SETTINGS_PATH = "/admin#choreographers";

const EVENT_COLUMNS =
  "id, kind, performance_date, created_at, showcases(genre_id, skipped, showcase_choreographers(user_id, profiles(username)))";

/**
 * 終わったうちの最後の1つと、これからの行事を読む。0045 を流していない DB では `events: null`
 */
export async function loadShowcaseEvents(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  today: DateString,
): Promise<{ events: ShowcaseEvent[] | null; error: { code?: string; message: string } | null }> {
  const [ahead, finished] = await Promise.all([
    supabase
      .from("showcase_events")
      .select(EVENT_COLUMNS)
      .gte("performance_date", today)
      .order("performance_date"),
    supabase
      .from("showcase_events")
      .select(EVENT_COLUMNS)
      .lt("performance_date", today)
      .order("performance_date", { ascending: false })
      .limit(1),
  ]);
  const error = ahead.error ?? finished.error;
  if (isMissingRelation(error)) return { events: null, error: null };
  if (error) return { events: null, error };
  return {
    events: (
      [...(finished.data ?? []), ...(ahead.data ?? [])] as {
        id: string;
        kind: ShowcaseEventKind;
        performance_date: DateString;
        created_at: string;
        showcases:
          | {
              genre_id: number;
              skipped: boolean;
              showcase_choreographers:
                | { user_id: string; profiles: { username: string } | null }[]
                | null;
            }[]
          | null;
      }[]
    ).map((row) => ({
      id: row.id,
      kind: row.kind,
      performanceDate: row.performance_date,
      createdOn: formatAsTokyoDate(row.created_at),
      genres: (row.showcases ?? []).map((showcase) => ({
        genreId: showcase.genre_id,
        skipped: showcase.skipped,
        choreographers: (showcase.showcase_choreographers ?? [])
          .map((c) => ({ userId: c.user_id, username: c.profiles?.username ?? "(不明)" }))
          .sort((a, b) => a.username.localeCompare(b.username, "ja")),
      })),
    })),
    error: null,
  };
}
