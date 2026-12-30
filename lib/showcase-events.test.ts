import assert from "node:assert/strict";
import { test } from "node:test";

import { buildAppDigest } from "@/lib/app-digest";
import { GENRES } from "@/lib/constants";
import {
  buildChoreoNotification,
  choreoReminder,
  choreoReminderWeek,
  showcaseName,
  undecidedGenreIds,
  upcomingShowcaseEvents,
  type ShowcaseEvent,
  type ShowcaseEventKind,
} from "@/lib/showcase-events";

/** `decided` のジャンルだけコレオがいる行事 */
function event(
  kind: ShowcaseEventKind,
  performanceDate: string,
  decided: number[] = [],
  skipped: number[] = [],
): ShowcaseEvent {
  return {
    id: `${kind}-${performanceDate}`,
    kind,
    performanceDate,
    createdOn: "2026-10-01",
    genres: GENRES.map((genre) => ({
      genreId: genre.id,
      skipped: skipped.includes(genre.id),
      choreographers: decided.includes(genre.id)
        ? [{ userId: `u${genre.id}`, username: "23BREAKa" }]
        : [],
    })),
  };
}
const ALL = GENRES.map((genre) => genre.id);

test("枠の名前は行事とジャンルから作る", () => {
  assert.equal(showcaseName("farewell", 1), "追いコン BREAK");
  assert.equal(showcaseName("freshman", 3), "フレパ POP");
});

test("「出ない」は決まったものとして数え、コレオのいないジャンルだけが未定", () => {
  assert.deepEqual(undecidedGenreIds(event("christmas", "2026-12-20", [1, 2, 3], [4, 5, 6, 7])), [8, 9]);
  assert.deepEqual(undecidedGenreIds(null), ALL);
});

test("前の行事の翌朝から7日ごとに知らせる", () => {
  const events = [event("festival", "2026-11-03", ALL), event("christmas", "2026-12-20", [1])];
  const days = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-10", "2026-11-11", "2026-11-18"];
  assert.deepEqual(
    days.filter((day) => buildChoreoNotification(events, day)),
    ["2026-11-04", "2026-11-11", "2026-11-18"],
  );
  assert.deepEqual(buildChoreoNotification(events, "2026-11-04"), {
    title: "コレオの再設定",
    body: "クリパのコレオを決めてください(あと8ジャンル)",
    tag: "choreo-2026-11-04",
  });
});

test("次の行事を登録していなくても知らせ、追いコンの次は翌年のフレパ", () => {
  const festival = choreoReminder([event("festival", "2026-11-03", ALL)], "2026-11-04");
  assert.equal(festival?.kind, "christmas");
  assert.deepEqual(festival?.genreIds, ALL);
  assert.equal(choreoReminder([event("farewell", "2027-03-10", ALL)], "2027-03-11")?.kind, "freshman");
});

test("全ジャンルが決まったら止まり、前の行事が終わるまでは先の行事を知らせない", () => {
  const events = [
    event("festival", "2026-11-03", ALL),
    event("christmas", "2026-12-20", [1, 2, 3, 4, 5, 6, 7], [8, 9]),
    event("farewell", "2027-03-10"),
  ];
  assert.equal(choreoReminder(events, "2026-11-04"), null);
  assert.equal(choreoReminder(events, "2026-12-20"), null);
  assert.equal(choreoReminder(events, "2026-12-21")?.kind, "farewell");
  assert.equal(choreoReminder(events, "2026-12-21")?.since, "2026-12-21");
});

test("行事が1つも無ければ知らせず、最初の1回は登録した日から数える", () => {
  assert.equal(choreoReminder([], "2026-11-04"), null);
  const first = [event("farewell", "2027-03-10")];
  assert.equal(choreoReminder(first, "2026-10-01")?.since, "2026-10-01");
  assert.ok(buildChoreoNotification(first, "2026-10-08"));
  assert.equal(buildChoreoNotification(first, "2026-10-09"), null);
});

test("起動時の窓の印は、週が変わると変わる", () => {
  const events = [event("festival", "2026-11-03", ALL)];
  const week = (day: string) => choreoReminderWeek(choreoReminder(events, day)!, day);
  assert.equal(week("2026-11-04"), week("2026-11-10"));
  assert.notEqual(week("2026-11-10"), week("2026-11-11"));
});

test("管理画面には4つの行事を次に来る順に並べる", () => {
  const rows = upcomingShowcaseEvents(
    [event("festival", "2026-11-03"), event("farewell", "2027-03-10")],
    "2026-11-04",
  );
  // クリパを登録していないので、一番近い追いコンから始まる
  assert.deepEqual(rows.map((row) => row.kind), ["farewell", "freshman", "festival", "christmas"]);
  assert.deepEqual(rows.map((row) => row.event?.id ?? null), ["farewell-2027-03-10", null, null, null]);
  assert.deepEqual(
    upcomingShowcaseEvents([event("festival", "2026-11-03")], "2026-11-04").map((row) => row.kind),
    ["christmas", "farewell", "freshman", "festival"],
  );
});

test("iOS アプリにも14日ぶんの通知を渡す。行事を渡さなければ作らない", () => {
  const events = [event("festival", "2026-11-03", ALL)];
  const titles = (list: ShowcaseEvent[]) =>
    buildAppDigest([], "2026-11-03", "2026-11-03T08:00", { round: null, keys: null }, list)
      .notifications.map((n) => `${n.at.slice(0, 10)} ${n.title} ${n.path}`);
  assert.deepEqual(titles(events), [
    "2026-11-04 コレオの再設定 /admin#choreographers",
    "2026-11-11 コレオの再設定 /admin#choreographers",
  ]);
  assert.deepEqual(titles([]), []);
});
