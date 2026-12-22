import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  sortUpcomingEvents,
  upcomingEventDateText,
  upcomingEventToMyEvent,
  upcomingEventWhen,
  type UpcomingEvent,
} from "./upcoming-events";

const base: UpcomingEvent = {
  id: "e1",
  title: "縦イベ",
  date: "2026-12-26",
  endDate: "2026-12-26",
  startTime: "13:00",
  endTime: "17:00",
  place: "ホール",
  note: "13:00 開場\n14:00 BREAK",
};

describe("upcomingEventWhen", () => {
  it("今日・明日・N日後", () => {
    assert.equal(upcomingEventWhen("2026-12-26", base), "今日");
    assert.equal(upcomingEventWhen("2026-12-25", base), "明日");
    assert.equal(upcomingEventWhen("2026-12-21", base), "5日後");
  });
  it("複数日のイベントは始まったあと最終日まで「開催中」", () => {
    const camp = { ...base, date: "2026-12-26", endDate: "2026-12-28" };
    assert.equal(upcomingEventWhen("2026-12-27", camp), "開催中");
    assert.equal(upcomingEventWhen("2026-12-28", camp), "開催中");
    assert.equal(upcomingEventWhen("2026-12-26", camp), "今日");
  });
});

describe("upcomingEventDateText", () => {
  it("1日・時刻あり", () => {
    assert.equal(upcomingEventDateText(base), "12/26(土) 13:00〜17:00");
  });
  it("複数日・終日", () => {
    assert.equal(
      upcomingEventDateText({ ...base, endDate: "2026-12-28", startTime: null, endTime: null }),
      "12/26(土)〜12/28(月) 終日",
    );
  });
});

describe("sortUpcomingEvents", () => {
  it("日付順、同じ日は終日が先で時刻順", () => {
    const list = sortUpcomingEvents([
      { ...base, id: "b", date: "2027-01-10", endDate: "2027-01-10" },
      { ...base, id: "c", startTime: "18:00", endTime: "20:00" },
      { ...base, id: "a", startTime: null, endTime: null },
    ]);
    assert.deepEqual(list.map((e) => e.id), ["a", "c", "b"]);
  });
});

describe("upcomingEventToMyEvent", () => {
  it("メモと最終日を持ったまま詳細の形にする", () => {
    const ev = upcomingEventToMyEvent({ ...base, endDate: "2026-12-27" });
    assert.equal(ev.kind, "event");
    assert.equal(ev.note, base.note);
    assert.equal(ev.lastDate, "2026-12-27");
    assert.equal(ev.allDay, false);
  });
  it("時刻の無いものは終日", () => {
    const ev = upcomingEventToMyEvent({ ...base, startTime: null, endTime: null });
    assert.equal(ev.allDay, true);
    assert.equal(ev.startTime, "00:00");
  });
});
