import { daysBetween, formatDateLabel } from "@/lib/time";
import type { DateString, MyEvent } from "@/lib/types";

/**
 * ホームの「近いイベント」(SPEC.md §6.7.1 / §6.7.13 / v1.76)
 *
 * ダウ「カレンダーの下に練習の予定が表示されるようになってると思うんだけど、イベントも別に表示できたらあついかなって」。
 * 日を選ばなくても、これからのサークルイベント (縦イベ・合宿など) が目に入るようにする。
 * 詳細やタイテはイベントのメモに書き、行を押すと詳細の窓で読める。
 */

/** 近いイベントに並べる範囲 (今日から何日先まで)。イベントは締切より少ないので長めに取る */
export const UPCOMING_EVENT_DAYS = 60;
/** 最初に見せる件数。残りは「ほか N件」で開く */
export const UPCOMING_EVENTS_VISIBLE = 3;

export interface UpcomingEvent {
  id: string;
  title: string;
  date: DateString;
  /** 最終日 (1日だけなら date と同じ) */
  endDate: DateString;
  /** 両方 null なら終日 */
  startTime: string | null;
  endTime: string | null;
  place: string;
  note: string | null;
}

/** 左に出す「いつ」: 開催中 / 今日 / 明日 / N日後 */
export function upcomingEventWhen(today: DateString, event: UpcomingEvent): string {
  if (event.date < today && today <= event.endDate) return "開催中";
  const days = daysBetween(today, event.date);
  if (days <= 0) return "今日";
  if (days === 1) return "明日";
  return `${days}日後`;
}

/** 2行目: 「12/26(土)〜12/28(月) 13:00〜17:00」「1/10(土) 終日」 */
export function upcomingEventDateText(event: UpcomingEvent): string {
  const days =
    event.endDate > event.date
      ? `${formatDateLabel(event.date)}〜${formatDateLabel(event.endDate)}`
      : formatDateLabel(event.date);
  const time =
    event.startTime && event.endTime ? `${event.startTime}〜${event.endTime}` : "終日";
  return `${days} ${time}`;
}

/** 始まる順 (同じ日は時刻のあるものを時刻順、終日は先) に並べる */
export function sortUpcomingEvents(events: UpcomingEvent[]): UpcomingEvent[] {
  return [...events].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
      a.title.localeCompare(b.title, "ja"),
  );
}

/** カレンダーの詳細の窓で開ける形にする (メモはそこで改行のまま出る) */
export function upcomingEventToMyEvent(event: UpcomingEvent): MyEvent {
  const allDay = event.startTime === null || event.endTime === null;
  return {
    kind: "event",
    sourceId: event.id,
    sourceIds: [event.id],
    date: event.date,
    startTime: allDay ? "00:00" : event.startTime!,
    endTime: allDay ? "24:00" : event.endTime!,
    title: event.title,
    location: event.place,
    numberId: null,
    genreCode: null,
    allDay,
    note: event.note,
    ...(event.endDate > event.date ? { lastDate: event.endDate } : {}),
  };
}
