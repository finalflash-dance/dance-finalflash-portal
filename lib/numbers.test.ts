import assert from "node:assert/strict";
import { test } from "node:test";

import { performanceCountdown } from "./numbers";

test("本番までの日数を言う", () => {
  assert.equal(performanceCountdown("2026-12-24", "2026-12-11"), "あと13日");
  assert.equal(performanceCountdown("2026-12-11", "2026-12-11"), "今日");
  assert.equal(performanceCountdown("2026-12-10", "2026-12-11"), "終了");
});
