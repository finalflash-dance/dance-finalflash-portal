/**
 * ナンバー (縦イベのチーム) まわりの純粋関数 (SPEC.md §6.3)
 *
 * DB には触らない。認可は RLS が完全メンバー制で担保しているので
 * (`is_number_member()`)、ここには権限判定を置かないこと。
 */

import { NUMBER_COLORS } from "@/lib/constants";
import { daysBetween } from "@/lib/time";
import type { DateString, MyEvent } from "@/lib/types";

/**
 * ナンバーの表示色。**id から決定的に決める**。
 *
 * 一覧の並び順で色を振ると、ナンバーが増減したときに既存のナンバーの色が
 * ずれてしまう。「あの青いやつ」で覚えている人が混乱するので、
 * id のハッシュから引く。端末や画面をまたいでも同じ色になる。
 */
export function numberColor(numberId: string): { bg: string; fg: string } {
  let hash = 0;
  for (let i = 0; i < numberId.length; i += 1) {
    // 32bit に収まるよう都度切り詰める (文字列長に依存せず安定させるため)
    hash = (hash * 31 + numberId.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % NUMBER_COLORS.length;
  return { bg: NUMBER_COLORS[index], fg: "#FFFFFF" };
}

/**
 * 本番の日までの言い方 (SPEC.md §6.3 / v1.65)。
 * 当日は「今日」、過ぎたら「終了」、それ以外は「あと◯日」
 */
export function performanceCountdown(date: string, today: string): string {
  const days = daysBetween(today, date);
  if (days === 0) return "今日";
  if (days < 0) return "終了";
  return `あと${days}日`;
}

/**
 * ナンバーの練習を月表示 (LabelCalendar) に出す形にする。マスには開始時刻を入れる
 * (1つのナンバーの中なので、名前を並べても見分けにならない)
 */
export function practicesByDate(
  numberId: string,
  practices: readonly {
    id: string;
    date: DateString;
    startTime: string;
    endTime: string;
    place: string;
  }[],
): Map<DateString, MyEvent[]> {
  const map = new Map<DateString, MyEvent[]>();
  for (const practice of practices) {
    const event: MyEvent = {
      kind: "number",
      sourceId: practice.id,
      sourceIds: [practice.id],
      date: practice.date,
      startTime: practice.startTime,
      endTime: practice.endTime,
      title: practice.startTime,
      location: practice.place,
      numberId,
      genreCode: null,
    };
    map.set(practice.date, [...(map.get(practice.date) ?? []), event]);
  }
  return map;
}
