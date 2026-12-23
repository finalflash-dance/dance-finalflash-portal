import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildGrid, cellKey, periodsWithSlots, reservationsWithoutPeriod, type SlotPeriod } from "./slot-grid";
import type { SlotInfo } from "./slots";

const periods: SlotPeriod[] = [
  { position: 1, startTime: "17:00", endTime: "19:00" },
  { position: 2, startTime: "19:10", endTime: "21:10" },
];

describe("日ごとのカードの行 (v1.85)", () => {
  it("決めた時間どおりのコマなら行は増えない", () => {
    assert.deepEqual(periodsWithSlots(periods, [{ startTime: "17:00", endTime: "19:00" }]), periods);
  });

  it("違う時間のコマは、その時間の行として時刻順に入り、⚠ にならない", () => {
    const slot = { id: "s1", startTime: "18:00", endTime: "19:30", status: "genre", genreId: 1 } as SlotInfo;
    const rows = periodsWithSlots(periods, [slot]);
    assert.deepEqual(
      rows.map((r) => `${r.position} ${r.startTime}-${r.endTime}`),
      ["1 17:00-19:00", "2 18:00-19:30", "3 19:10-21:10"],
    );
    const date = "2027-05-10";
    const { cells, offGrid } = buildGrid({
      dates: [date],
      rooms: [{ id: 7, section: "7号館" }],
      periodsFor: () => rows,
      rowCount: () => rows.length,
      reservations: [{ id: "r1", date, startTime: "17:00", endTime: "21:30", roomId: 7, slots: [slot] }],
    });
    assert.equal(cells.get(cellKey(date, 7, 2))?.kind, "genre");
    assert.equal(cells.get(cellKey(date, 7, 1))?.kind, "conflict");
    assert.equal(offGrid.length, 0);
  });
});

describe("コマの時間に合わない予約 (v1.90)", () => {
  const reservation = (startTime: string, endTime: string, slots: unknown[] = []) => ({ startTime, endTime, slots });
  const unfit = (...reservations: ReturnType<typeof reservation>[]) =>
    reservationsWithoutPeriod(reservations, () => periods).map((r) => `${r.startTime}-${r.endTime}`);

  it("一部しか重ならない予約と、まったく重ならない予約を出す", () => {
    assert.deepEqual(unfit(reservation("17:30", "19:00"), reservation("13:00", "15:00")), ["17:30-19:00", "13:00-15:00"]);
  });

  it("コマが1つでも入る予約と、もうコマを置いた予約は出さない", () => {
    assert.deepEqual(
      unfit(reservation("09:00", "21:30"), reservation("17:00", "19:00"), reservation("13:00", "15:00", [{}])),
      [],
    );
  });
});
