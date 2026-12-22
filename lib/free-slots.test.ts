import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { DayBlock } from "@/components/DayGrid";

import { freeRoomCounts, upcomingFreeRows } from "./free-slots";

function open(id: string, roomId: number, startTime: string, endTime: string, claims: [string, string][] = []): DayBlock {
  return {
    id,
    roomId,
    startTime,
    endTime,
    status: "open",
    genreCode: null,
    targetGenerations: null,
    note: null,
    claims: claims.map(([s, e], index) => ({
      id: `${id}-c${index}`,
      userId: "u",
      username: "22POPさくら",
      startTime: s,
      endTime: e,
      purpose: null,
    })),
  };
}

const today = "2027-01-10";
const ranges = (rows: ReturnType<typeof upcomingFreeRows>) =>
  rows.map((row) => `${row.block.roomId} ${row.range.startTime}-${row.range.endTime}`);

describe("空き時間の一覧", () => {
  it("申請済みを除いた区間を早い順に並べる", () => {
    const blocks = [
      open("a", 2, "18:00", "21:00", [["19:00", "20:00"]]),
      open("b", 1, "18:00", "19:00"),
      { ...open("c", 3, "09:00", "12:00"), status: "genre" as const },
    ];
    assert.deepEqual(ranges(upcomingFreeRows(blocks, { date: "2027-01-11", today, now: "15:00" })), [
      "1 18:00-19:00",
      "2 18:00-19:00",
      "2 20:00-21:00",
    ]);
  });

  it("今日は今より前を落とし、開始を10分単位に切り上げる", () => {
    const blocks = [open("a", 1, "09:00", "12:00"), open("b", 2, "14:00", "18:00"), open("c", 3, "13:00", "15:10")];
    assert.deepEqual(ranges(upcomingFreeRows(blocks, { date: today, today, now: "15:03" })), [
      "2 15:10-18:00",
    ]);
  });

  it("過ぎた日は出さない", () => {
    assert.deepEqual(upcomingFreeRows([open("a", 1, "09:00", "12:00")], { date: "2027-01-09", today, now: "00:00" }), []);
  });

  it("空きのある部屋を日ごとに数える(同じ部屋は1つ)", () => {
    const counts = freeRoomCounts(
      {
        "2027-01-11": [open("a", 1, "18:00", "21:00", [["19:00", "20:00"]]), open("b", 2, "18:00", "19:00")],
        "2027-01-12": [open("c", 1, "18:00", "19:00", [["18:00", "19:00"]])],
      },
      { today, now: "12:00" },
    );
    assert.deepEqual([...counts], [["2027-01-11", 2]]);
  });
});
