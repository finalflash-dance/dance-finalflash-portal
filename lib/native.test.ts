import assert from "node:assert/strict";
import { test } from "node:test";

import { appUrlToPath, safeAppPath } from "./native";

test("知らない URL は無視する", () => {
  assert.equal(appUrlToPath("ffcalendar://other"), null);
  assert.equal(appUrlToPath("https://example.com/auth/callback?code=x"), null);
});

test("ウィジェットから開く画面を読み取る", () => {
  assert.equal(
    appUrlToPath("ffcalendar://open?path=%2F%3Fdate%3D2026-11-09"),
    "/?date=2026-11-09",
  );
});

test("サイトの外へ出る道順は開かない", () => {
  assert.equal(appUrlToPath("ffcalendar://open?path=https://evil.example"), null);
  assert.equal(safeAppPath("//evil.example"), null);
  assert.equal(safeAppPath("/numbers/1"), "/numbers/1");
});
