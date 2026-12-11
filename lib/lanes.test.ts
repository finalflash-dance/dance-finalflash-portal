import assert from "node:assert/strict";
import { test } from "node:test";

import { packLanes } from "./lanes";

test("重ならないものは1列", () => {
  const out = packLanes([{ start: 0, end: 60 }, { start: 60, end: 120 }]);
  assert.deepEqual(out.map((o) => [o.lane, o.lanes]), [[0, 1], [0, 1]]);
});

test("同じ時間は横に並ぶ", () => {
  const out = packLanes([{ start: 600, end: 720 }, { start: 600, end: 720 }, { start: 660, end: 780 }]);
  assert.deepEqual(out.map((o) => [o.lane, o.lanes]), [[0, 3], [1, 3], [2, 3]]);
});

test("空いた列は使い回す", () => {
  const out = packLanes([{ start: 0, end: 60 }, { start: 30, end: 120 }, { start: 60, end: 90 }]);
  assert.deepEqual(out.map((o) => [o.item.start, o.lane, o.lanes]), [[0, 0, 2], [30, 1, 2], [60, 0, 2]]);
});

test("離れた一群は別々に数える", () => {
  const out = packLanes([{ start: 0, end: 60 }, { start: 0, end: 60 }, { start: 200, end: 260 }]);
  assert.deepEqual(out.map((o) => o.lanes), [2, 2, 1]);
});
