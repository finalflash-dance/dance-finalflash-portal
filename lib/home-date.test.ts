import assert from "node:assert/strict";
import { test } from "node:test";

import { homeDateFromSearch, isInRange } from "./home-date";

test("アドレスに日付が無ければ今日", () => {
  assert.equal(homeDateFromSearch("", "2026-12-12"), "2026-12-12");
  assert.equal(homeDateFromSearch("?foo=1", "2026-12-12"), "2026-12-12");
});

test("?date= の日を使う", () => {
  assert.equal(homeDateFromSearch("?date=2026-12-09", "2026-12-12"), "2026-12-09");
  assert.equal(homeDateFromSearch("?date=2026-10-01", "2026-12-12"), "2026-10-01");
});

test("形の違う日付は今日にする", () => {
  assert.equal(homeDateFromSearch("?date=10-01", "2026-12-12"), "2026-12-12");
  assert.equal(homeDateFromSearch("?date=", "2026-12-12"), "2026-12-12");
});

test("範囲の中か", () => {
  assert.equal(isInRange("2026-12-12", "2026-08-01", "2026-12-31"), true);
  assert.equal(isInRange("2027-01-01", "2026-08-01", "2026-12-31"), false);
  assert.equal(isInRange("2026-07-31", "2026-08-01", "2026-12-31"), false);
});
