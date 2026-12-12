import assert from "node:assert/strict";
import { test } from "node:test";

import { isReturnArrival, isTabPath } from "./back-navigation";

test("戻るとして push した先に着いたときだけ印が付く", () => {
  assert.equal(isReturnArrival("/history", "/history"), true);
  assert.equal(isReturnArrival("/history?month=2026-12", "/history"), true);
  assert.equal(isReturnArrival("/history", "/staff"), false);
  assert.equal(isReturnArrival(null, "/history"), false);
});

test("下のタブの画面", () => {
  assert.equal(isTabPath("/"), true);
  assert.equal(isTabPath("/number-cal"), true);
  assert.equal(isTabPath("/demo"), true);
  assert.equal(isTabPath("/demo/number-cal"), true);
  assert.equal(isTabPath("/history"), false);
});
