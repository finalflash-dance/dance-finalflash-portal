/**
 * 予約枠をコマの時間に割って、日程調整の候補にする (SPEC.md §6.8.4 / v1.35・v1.85)。
 *
 * **折衝が決めたコマの時間 (月の基準と、日×建物の例外。§6.2 Step2) で区切る。**
 * 施設の予約は「09:00〜21:30」のように長く取ってあることが多く、その中に丸ごと入る
 * コマだけを候補にする。残った時間は候補にせず、公開のときに「空き」になる。
 *
 * コマの時間をまだ決めていない月だけ、過去のコマ割り表の区切り (7号館・講堂 90分×2、
 * フレスコ 70分×3、土日 90分×5) に始まりと終わりがぴったり合えば当てる。
 * どちらにも当てはまらなければ、予約枠をそのまま1コマにする。
 */
import { periodsFor, type PeriodTable } from "@/lib/slot-grid";
import { toMinutes } from "@/lib/time";

import { EVENING_70, EVENING_90, HOLIDAY_110, WEEKEND_90, type Times } from "./scenarios";
import type { Candidate } from "./types";

const PATTERNS: Times[] = [EVENING_90, EVENING_70, WEEKEND_90, HOLIDAY_110];

export interface ReservationLike {
  date: string;
  startTime: string;
  endTime: string;
  roomId: number;
  section: string;
}

/** その予約枠の中に置くコマの時間 */
function timesFor(r: ReservationLike, table: PeriodTable | null): Times {
  if (table) {
    const inside = periodsFor(table, r.date, r.section).filter(
      (p) =>
        toMinutes(p.startTime) >= toMinutes(r.startTime) &&
        toMinutes(p.endTime) <= toMinutes(r.endTime),
    );
    if (inside.length > 0) return inside.map((p) => [p.startTime, p.endTime]);
  } else {
    const pattern = PATTERNS.find(
      (p) => p[0][0] === r.startTime && p[p.length - 1][1] === r.endTime,
    );
    if (pattern) return pattern;
  }
  return [[r.startTime, r.endTime]];
}

export function candidatesFromReservations(
  reservations: ReservationLike[],
  /** 保存してあるコマの時間。まだ決めていない月は null */
  table: PeriodTable | null = null,
): Candidate[] {
  const out: Candidate[] = [];
  for (const r of reservations) {
    for (const [startTime, endTime] of timesFor(r, table)) {
      out.push({
        id: `${r.date}-${r.roomId}-${startTime}`,
        date: r.date,
        section: r.section,
        roomId: r.roomId,
        startTime,
        endTime,
      });
    }
  }
  return out.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
}
