/**
 * 出欠管理 (SPEC.md §6.4.2)
 *
 * 「行が無い人 = 出席」が大前提。既定行を作らないので、参加者名簿と
 * `attendances` を突き合わせて初めて一覧が作れる。
 *
 * **認可は RLS が持っている** (`mod_att` が「自分の出欠のみ・かつ参加者のみ」を
 * DB で強制し、`sel_att` がナンバー練の出欠を非メンバーから隠す)。
 * ここにあるのは表示のための組み立てだけで、権限判定は置かないこと。
 */

import { fromMinutes, toMinutes } from "@/lib/time";
import type { AttendanceStatus, TimeString } from "@/lib/types";

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: "出席",
  absent: "欠席",
  late: "遅刻",
  leave_early: "早退",
};

/** 時刻の意味が状態で変わるので、入力欄の見出しもここで決める */
export const ATTENDANCE_TIME_LABELS: Record<AttendanceStatus, string> = {
  present: "",
  absent: "",
  late: "到着予定",
  leave_early: "退出予定",
};

export interface AttendanceRow {
  userId: string;
  status: AttendanceStatus;
  /** late=到着予定時刻 / leave_early=退出予定時刻 */
  timeValue: TimeString | null;
  /** 理由 (v1.33)。書かなくてもよい */
  reason?: string | null;
}

/**
 * 押すだけで入る理由 (SPEC §6.4.2 / v1.33)。毎回打つのは面倒で、
 * 結局書かれなくなるので、よくあるものを並べておく
 */
export const ATTENDANCE_REASON_PRESETS = ["授業", "バイト", "体調不良", "就活", "用事"] as const;

/** 理由の長さの上限。DB の CHECK (0024) と同じ */
export const ATTENDANCE_REASON_MAX = 40;

export interface Participant {
  userId: string;
  username: string;
  /** 行が無ければ null = 未回答 (v1.36。それまでは出席扱い) */
  attendance: AttendanceRow | null;
}

/** 一覧に出す表示。「出席」「欠席」「遅刻 15:00」「早退 15:00」/ 行が無ければ「未回答」 */
export function formatAttendance(row: AttendanceRow | null, unansweredLabel = "未回答"): string {
  if (!row) return unansweredLabel;
  const label = ATTENDANCE_LABELS[row.status];
  return row.timeValue ? `${label} ${row.timeValue}` : label;
}

/**
 * 参加者名簿と出欠行を突き合わせる。
 * 未登録(=出席)を先に、登録済みを後ろにまとめると、
 * 「誰が来られないのか」を上から探さずに済む。
 */
export function buildParticipants(
  people: { userId: string; username: string }[],
  attendances: AttendanceRow[],
): Participant[] {
  const byUser = new Map(attendances.map((row) => [row.userId, row]));
  return people
    .map((person) => ({
      userId: person.userId,
      username: person.username,
      attendance: byUser.get(person.userId) ?? null,
    }))
    .sort((a, b) => {
      // 来られない人 → 未回答 → 出席 の順。誰が来られないかを上から探さずに済む
      const rank = (p: Participant) =>
        !p.attendance ? 1 : p.attendance.status === "present" ? 2 : 0;
      return rank(a) - rank(b) || a.username.localeCompare(b.username, "ja");
    });
}

/**
 * 遅刻・早退の時刻として妥当か (SPEC §6.4.2 / v1.11)。
 *
 * **1分刻みの自由入力**。v1.11 で15分刻みのプルダウンを廃止した —
 * 実際の到着・退出時刻は15分刻みに乗らないため。
 * 練習の時間帯の外を弾いたりもしない (「開始前に帰る」はありえないが、
 * 遅刻が翌日にまたがるような入力を無理に禁じても得が無い)。
 */
export function isValidAttendanceTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

const DAY_MINUTES = 24 * 60;

/** 練習の開始と終了を分で。終了が開始以前なら翌日まで (§6.3 / v1.21 の深夜練) */
function slotMinutes(startTime: string, endTime: string): { start: number; end: number } {
  const start = toMinutes(startTime);
  let end = toMinutes(endTime);
  if (end <= start) end += DAY_MINUTES;
  return { start, end };
}

/**
 * 遅刻・早退のダイヤルで選べる時刻 (SPEC §6.4.2 / v1.74)。
 * 練習の開始の1分後から終了の1分前まで、1分刻み。深夜練は日付をまたいで並べる
 * (23:59 の次は 00:00)。練習が2分より短いときは空にする
 */
export function attendanceTimeOptions(startTime: string, endTime: string): TimeString[] {
  const { start, end } = slotMinutes(startTime, endTime);
  const options: TimeString[] = [];
  for (let m = start + 1; m < end; m += 1) options.push(fromMinutes(m % DAY_MINUTES));
  return options;
}

/**
 * ダイヤルを開いたときの時刻 (v1.74)。前に登録した時刻が選べる範囲にあればそれ。
 * 無ければ遅刻は開始の15分後、早退は終了の30分前 (短い練習では真ん中)
 */
export function defaultAttendanceTime(
  status: "late" | "leave_early",
  startTime: string,
  endTime: string,
  current: string | null,
): TimeString | null {
  const options = attendanceTimeOptions(startTime, endTime);
  if (options.length === 0) return null;
  if (current && options.includes(current as TimeString)) return current as TimeString;
  // options[i] は開始の i+1 分後
  const want = status === "late" ? 14 : options.length - 30;
  const index = want >= 0 && want < options.length ? want : Math.floor(options.length / 2);
  return options[index];
}

/** 練習の中での位置 (開始から何分か)。深夜練の翌日側も正の数になる */
export function minutesIntoSlot(time: string, startTime: string): number {
  const offset = toMinutes(time) - toMinutes(startTime);
  return offset < 0 ? offset + DAY_MINUTES : offset;
}
