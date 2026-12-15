import assert from "node:assert/strict";
import { test } from "node:test";

import {
  attendanceTimeOptions,
  defaultAttendanceTime,
  minutesIntoSlot,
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
