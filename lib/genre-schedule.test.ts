import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type ScheduleItem,
  eventPeople,
  mergeGenerations,
  pickAttendances,
  practicePeople,
  sortSchedule,
} from "@/lib/genre-schedule";

const audience = [
  { userId: "a", username: "26BREAKあおい" },
  { userId: "b", username: "25HIPHOPはると" },
  { userId: "c", username: "24BREAKゆい" },
];

test("1月からの練習は、答えていない人も参加", () => {
  const people = practicePeople(
    audience,
    [
      { userId: "a", status: "absent", timeValue: null, reason: "授業" },
      { userId: "b", status: "late", timeValue: "19:30", reason: "バイト" },
    ],
    "2027-01-06",
  );
  const byName = new Map(people.map((p) => [p.name, p]));
  assert.deepEqual(byName.get("あおい"), {
    username: "26BREAKあおい",
    name: "あおい",
    status: "absent",
    time: null,
  });
  assert.equal(byName.get("はると")?.status, "late");
  assert.equal(byName.get("はると")?.time, "19:30");
  assert.equal(byName.get("ゆい")?.status, "present");
});

test("12月までの練習で答えていない人は、参加にしない", () => {
  const people = practicePeople(audience, [], "2026-12-31");
  assert.deepEqual(new Set(people.map((p) => p.status)), new Set(["unanswered"]));
});

test("最初から参加になるのは1月1日の練習から", () => {
  const people = practicePeople(audience, [], "2027-01-01");
  assert.deepEqual(new Set(people.map((p) => p.status)), new Set(["present"]));
});

test("12月までの練習でも、出席と答えた人は参加", () => {
  const people = practicePeople(
    audience,
    [{ userId: "a", status: "present", timeValue: null }],
    "2026-12-31",
  );
  assert.equal(people.find((p) => p.name === "あおい")?.status, "present");
});

test("時刻を返すのは遅刻と早退だけ", () => {
  const people = practicePeople(
    audience,
    [
      { userId: "a", status: "leave_early", timeValue: "20:15" },
      { userId: "b", status: "absent", timeValue: "20:15" },
      { userId: "c", status: "present", timeValue: "20:15" },
    ],
    "2027-01-06",
  );
  assert.deepEqual(
    Object.fromEntries(people.map((p) => [p.name, p.time])),
    { あおい: "20:15", はると: null, ゆい: null },
  );
});

test("イベントの「未定」は、未回答と分けて返す", () => {
  const people = eventPeople(audience, [{ userId: "a", status: "undecided" }]);
  assert.deepEqual(people.map((p) => p.status), ["undecided", "unanswered", "unanswered"]);
});

test("理由は返さない", () => {
  const people = practicePeople(
    audience,
    [{ userId: "a", status: "absent", timeValue: null, reason: "体調不良" }],
    "2027-01-06",
  );
  assert.equal(JSON.stringify(people).includes("体調不良"), false);
});

test("対象でない人の行は返さない", () => {
  const people = practicePeople(
    audience,
    [{ userId: "z", status: "absent", timeValue: null }],
    "2027-01-06",
  );
  assert.equal(people.length, 3);
  assert.equal(people.some((p) => p.status === "absent"), false);
});

test("イベントは1月からも、答えていない人を参加にしない", () => {
  const people = eventPeople(audience, [
    { userId: "a", status: "going" },
    { userId: "b", status: "not_going" },
    { userId: "z", status: "going" },
  ]);
  assert.deepEqual(
    people.map((p) => [p.name, p.status]),
    [
      ["あおい", "present"],
      ["はると", "absent"],
      ["ゆい", "unanswered"],
    ],
  );
});

test("2部屋の練習で1人が2行持っていたら、代表の部屋の行を採る", () => {
  const rows = [
    { sourceId: "s2", userId: "a", status: "absent" as const, timeValue: null },
    { sourceId: "s1", userId: "a", status: "late" as const, timeValue: "20:00" },
    { sourceId: "s2", userId: "b", status: "absent" as const, timeValue: null },
    { sourceId: "s9", userId: "c", status: "absent" as const, timeValue: null },
  ];
  assert.deepEqual(
    pickAttendances(rows, ["s1", "s2"]).map((r) => [r.userId, r.status]),
    [
      ["a", "late"],
      ["b", "absent"],
    ],
  );
});

test("部屋ごとに対象期が違えば合わせ、期を問わない部屋があれば全員", () => {
  assert.deepEqual(mergeGenerations([[26], [25, 26]]), [25, 26]);
  assert.equal(mergeGenerations([[26], null]), null);
  assert.equal(mergeGenerations([null]), null);
});

test("日付、時刻の無いもの、開始時刻の順に並べる", () => {
  const item = (id: string, date: string, startTime: string | null): ScheduleItem => ({
    ids: [id],
    kind: "official",
    title: "",
    date,
    endDate: null,
    startTime,
    endTime: startTime,
    place: "",
    people: [],
  });
  assert.deepEqual(
    sortSchedule([
      item("d", "2027-01-07", "20:30"),
      item("c", "2027-01-07", "19:15"),
      item("b", "2027-01-07", null),
      item("a", "2027-01-06", "21:00"),
    ]).map((i) => i.ids[0]),
    ["a", "b", "c", "d"],
  );
});
