import assert from "node:assert/strict";
import { test } from "node:test";

import { unassignedRanges } from "@/lib/slots";

const range = (startTime: string, endTime: string) => ({ startTime, endTime });

test("コマの間の10分は空きにしない。枠の前後に余った時間は空きにする", () => {
  assert.deepEqual(
    unassignedRanges(range("17:00", "21:30"), [
      range("18:00", "19:30"),
      range("19:40", "21:10"),
    ]),
    [range("17:00", "18:00"), range("21:10", "21:30")],
  );
});

test("コマの間でも10分より長ければ空きにする", () => {
  assert.deepEqual(
    unassignedRanges(range("18:00", "21:10"), [
      range("18:00", "19:10"),
      range("19:30", "21:10"),
    ]),
    [range("19:10", "19:30")],
  );
});

test("枠の最初と最後の10分は空きのまま", () => {
  assert.deepEqual(
    unassignedRanges(range("18:00", "19:50"), [range("18:10", "19:40")]),
    [range("18:00", "18:10"), range("19:40", "19:50")],
  );
});

test("コマの無い枠は丸ごと空き", () => {
  assert.deepEqual(unassignedRanges(range("18:00", "21:00"), []), [range("18:00", "21:00")]);
});
