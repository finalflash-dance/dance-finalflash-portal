import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadDefaultJapaneseParser } from "budoux";

describe("BudouX の文節分け", () => {
  it("語の途中で切らない", () => {
    const parts = loadDefaultJapaneseParser().parse("3役の承認後に練習場所の予定に反映されます");
    assert.equal(parts.join(""), "3役の承認後に練習場所の予定に反映されます");
    assert.ok(parts.length > 1);
    assert.ok(parts.every((part) => !part.startsWith("場所") && !part.endsWith("練習場")));
  });
});
