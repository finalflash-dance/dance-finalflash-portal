import assert from "node:assert/strict";
import { test } from "node:test";

import {
  attendanceTimeOptions,
  attendsByDefault,
  buildParticipants,
  countAttendance,
  defaultAttendanceTime,
  minutesIntoSlot,
  type AttendanceRow,
} from "./attendance";

test("遅刻・早退の時刻は開始の1分後から終了の1分前まで1分刻み", () => {
  const options = attendanceTimeOptions("18:00", "19:30");
  assert.equal(options[0], "18:01");
  assert.equal(options.at(-1), "19:29");
  assert.equal(options.length, 89);
});

test("深夜練は日付をまたいで並ぶ", () => {
  const options = attendanceTimeOptions("23:00", "01:00");
  assert.equal(options[0], "23:01");
  assert.ok(options.includes("23:59"));
  assert.equal(options[options.indexOf("23:59") + 1], "00:00");
  assert.equal(options.at(-1), "00:59");
});

test("短すぎる練習では選べる時刻が無い", () => {
  assert.deepEqual(attendanceTimeOptions("18:00", "18:01"), []);
  assert.equal(defaultAttendanceTime("late", "18:00", "18:01", null), null);
});

test("ダイヤルの初期値は前の登録、無ければ遅刻は15分後・早退は30分前", () => {
  assert.equal(defaultAttendanceTime("late", "18:00", "21:00", null), "18:15");
  assert.equal(defaultAttendanceTime("leave_early", "18:00", "21:00", null), "20:30");
  assert.equal(defaultAttendanceTime("late", "18:00", "21:00", "19:07"), "19:07");
  // 範囲の外の古い登録は使わない
  assert.equal(defaultAttendanceTime("late", "18:00", "21:00", "22:00"), "18:15");
  // 短い練習は真ん中
  assert.equal(defaultAttendanceTime("leave_early", "18:00", "18:20", null), "18:10");
});

test("練習の中での位置は深夜練の翌日側も正になる", () => {
  assert.equal(minutesIntoSlot("19:00", "18:00"), 60);
  assert.equal(minutesIntoSlot("00:30", "23:00"), 90);
});

const PEOPLE = ["a", "b", "c", "d", "e", "f"].map((id) => ({ userId: id, username: `22BREAK${id}` }));
const ROWS: AttendanceRow[] = [
  { userId: "b", status: "present", timeValue: null },
  { userId: "c", status: "late", timeValue: "19:00" },
  { userId: "d", status: "leave_early", timeValue: "20:00" },
  { userId: "e", status: "absent", timeValue: null, reason: "授業" },
];
const statusOf = (list: ReturnType<typeof buildParticipants>) =>
  Object.fromEntries(list.map((p) => [p.userId, p.status]));

test("最初から参加になるのは1月1日の練習から", () => {
  assert.equal(attendsByDefault("2026-12-31"), false);
  assert.equal(attendsByDefault("2027-01-01"), true);
  assert.equal(attendsByDefault("2027-02-10"), true);
});

test("1月からの練習では、行が無い人は参加に数え、未回答は出ない", () => {
  const list = buildParticipants(PEOPLE, ROWS, attendsByDefault("2027-01-01"));
  assert.deepEqual(statusOf(list), {
    a: "present", b: "present", c: "late", d: "leave_early", e: "absent", f: "present",
  });
  assert.deepEqual(countAttendance(list), { present: 3, partial: 2, absent: 1, none: 0 });
  // 答えた行は理由ごとそのまま残り、行が無い人に行は作らない
  assert.equal(list.find((p) => p.userId === "e")?.attendance?.reason, "授業");
  assert.equal(list.find((p) => p.userId === "a")?.attendance, null);
  // 参加の人は、答えたかどうかで並びが分かれない
  assert.deepEqual(list.filter((p) => p.status === "present").map((p) => p.userId), ["a", "b", "f"]);
});

test("12月までの練習では、行が無い人は未回答のまま", () => {
  const list = buildParticipants(PEOPLE, ROWS, attendsByDefault("2026-12-31"));
  assert.equal(statusOf(list).a, null);
  assert.deepEqual(countAttendance(list), { present: 1, partial: 2, absent: 1, none: 2 });
});

test("誰も答えていない1月の練習は、全員が参加", () => {
  const list = buildParticipants(PEOPLE, [], attendsByDefault("2027-01-08"));
  assert.deepEqual(countAttendance(list), { present: 6, partial: 0, absent: 0, none: 0 });
});
