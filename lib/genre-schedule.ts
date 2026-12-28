/**
 * ジャンルの練習日程と出欠を、外から読める形にする (SPEC.md §8.18 / v1.96)
 *
 * ここは組み立てだけ。DB から引くのは lib/genre-schedule-server.ts。
 * **理由とメモは返さない**: スプレッドシートは共有した相手の全員に見えるため。
 */
import { type AttendanceRow, attendsByDefault, buildParticipants } from "@/lib/attendance";
import { splitMemberName } from "@/lib/member-name";
import type { AttendanceStatus, DateString, EventAnswerStatus, TimeString } from "@/lib/types";

/** unanswered = 未回答 / undecided = イベントで「未定」と答えた */
export type ScheduleStatus = AttendanceStatus | "undecided" | "unanswered";

/** official = 公式練 / studio = スタ練 / claim = 空き申請のジャンル練 / event = イベント */
export type ScheduleKind = "official" | "studio" | "claim" | "event";

export interface SchedulePerson {
  /** アプリの表示名 (例: 26HIPHOPたろう) */
  username: string;
  /** 期とジャンルを除いた名前 (例: たろう) */
  name: string;
  status: ScheduleStatus;
  /** 遅刻は到着予定、早退は退出予定の時刻。それ以外は null */
  time: TimeString | null;
}

export interface ScheduleItem {
  /** 変わらない印。部屋を2つ使う公式練は、部屋ごとのコマの印がすべて入る */
  ids: string[];
  kind: ScheduleKind;
  title: string;
  date: DateString;
  /** 合宿のように何日も続くイベントの最終日。1日で終わるなら null */
  endDate: DateString | null;
  /** 時刻の決まっていないイベントは null */
  startTime: TimeString | null;
  endTime: TimeString | null;
  place: string;
  people: SchedulePerson[];
}

export interface AudienceMember {
  userId: string;
  username: string;
}

/**
 * まとめた公式練の対象期。部屋ごとに対象期が違えば合わせ、1つでも期を問わないなら null
 */
export function mergeGenerations(list: readonly (number[] | null)[]): number[] | null {
  const all = new Set<number>();
  for (const generations of list) {
    if (generations === null) return null;
    for (const generation of generations) all.add(generation);
  }
  return [...all].sort((a, b) => a - b);
}

/**
 * まとめた練習では1人が部屋ごとに行を持つことがある (§6.4.2)。先に並んだ印のものを採る
 */
export function pickAttendances(
  rows: readonly (AttendanceRow & { sourceId: string })[],
  sourceIds: readonly string[],
): AttendanceRow[] {
  const picked = new Map<string, AttendanceRow>();
  for (const id of sourceIds) {
    for (const row of rows) {
      if (row.sourceId === id && !picked.has(row.userId)) picked.set(row.userId, row);
    }
  }
  return [...picked.values()];
}

/** 練習の出欠。行が無い人の読み方は画面と同じ (`attendsByDefault`) */
export function practicePeople(
  audience: readonly AudienceMember[],
  attendances: AttendanceRow[],
  date: DateString,
): SchedulePerson[] {
  return buildParticipants([...audience], attendances, attendsByDefault(date)).map((p) => {
    const status = p.status ?? "unanswered";
    const timed = status === "late" || status === "leave_early";
    return person(p.username, status, timed ? (p.attendance?.timeValue ?? null) : null);
  });
}

const EVENT_STATUS: Record<EventAnswerStatus, ScheduleStatus> = {
  going: "present",
  not_going: "absent",
  undecided: "undecided",
};

/** イベントの出席。練習と違い、答えていない人は1月からも「未回答」(§6.7.1) */
export function eventPeople(
  audience: readonly AudienceMember[],
  answers: readonly { userId: string; status: EventAnswerStatus }[],
): SchedulePerson[] {
  const byUser = new Map(answers.map((answer) => [answer.userId, answer.status]));
  return audience.map(({ userId, username }) => {
    const answer = byUser.get(userId);
    return person(username, answer ? EVENT_STATUS[answer] : "unanswered", null);
  });
}

function person(username: string, status: ScheduleStatus, time: TimeString | null): SchedulePerson {
  return { username, name: splitMemberName(username).name, status, time };
}

/** 日付 → 時刻の無いもの → 開始時刻の順 */
export function sortSchedule(items: ScheduleItem[]): ScheduleItem[] {
  return [...items].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
      (a.endTime ?? "").localeCompare(b.endTime ?? "") ||
      a.ids[0].localeCompare(b.ids[0]),
  );
}
