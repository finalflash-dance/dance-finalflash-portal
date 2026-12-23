import assert from "node:assert/strict";
import { test } from "node:test";

import { markReadHere, onUnreadChange, readHereAt, undoReadHere } from "./unread-notifications";

const AT = "2026-12-22T00:00:00.000Z";

test("読むと1つ減り、同じお知らせを二度押しても二重に減らない", () => {
  let unread = 3;
  const stop = onUnreadChange((change) => (unread += change));
  markReadHere("a", AT);
  markReadHere("a", AT);
  assert.equal(unread, 2);
  assert.equal(readHereAt("a"), AT);
  markReadHere("b", AT);
  assert.equal(unread, 1);
  stop();
});

test("保存に失敗したら戻る。読んでいないものを戻しても増えない", () => {
  let unread = 1;
  const stop = onUnreadChange((change) => (unread += change));
  markReadHere("c", AT);
  undoReadHere("c");
  undoReadHere("c");
  assert.equal(unread, 1);
  assert.equal(readHereAt("c"), null);
  stop();
});

test("止めたあとは伝わらない", () => {
  let unread = 1;
  onUnreadChange((change) => (unread += change))();
  markReadHere("d", AT);
  assert.equal(unread, 1);
});
