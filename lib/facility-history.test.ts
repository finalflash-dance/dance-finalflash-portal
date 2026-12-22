import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { historyFilters, usageDays, usageTotals, type UsageEntry } from "./facility-history";

function entry(partial: Partial<UsageEntry>): UsageEntry {
  return {
    id: Math.random().toString(36),
    date: "2026-12-10",
    room_id: 1,
    room: "B201",
    section: "第2体育館",
    start_time: "18:00:00",
    end_time: "21:00:00",
    kind: "official",
    group_name: "HIPHOP",
    applicant: null,
    note: null,
    minutes: 180,
    ...partial,
  };
}

describe("使用記録 (v1.65)", () => {
  it("既定の表示は使用記録のジャンル", () => {
    const filters = historyFilters({}, "2026-12-11");
    assert.equal(filters.view, "usage");
    assert.equal(filters.side, "genre");
  });

  it("ジャンルの合計は公式練とジャンル練を合わせ、ナンバー練と旧申請は入れない", () => {
    const totals = usageTotals(
      [
        entry({}),
        entry({ kind: "claim_genre", minutes: 60 }),
        entry({ kind: "claim_number", group_name: "Crazy" }),
        entry({ kind: "legacy", group_name: null }),
      ],
      "genre",
    );
    assert.deepEqual(totals, [{ name: "HIPHOP", count: 2, minutes: 240 }]);
  });

  it("バトルとセッション会は「イベント」の側に出し、ジャンルとナンバーには入れない", () => {
    const entries = [
      entry({ kind: "claim_battle", group_name: "バトル", minutes: 120 }),
      entry({ kind: "claim_session", group_name: "セッション会", minutes: 60 }),
    ];
    assert.deepEqual(usageTotals(entries, "event").map((t) => t.name), ["バトル", "セッション会"]);
    assert.deepEqual(usageTotals(entries, "genre"), []);
    assert.deepEqual(usageTotals(entries, "number"), []);
    assert.equal(historyFilters({ side: "event" }, "2026-12-11").side, "event");
  });

  it("同じ日・同じ時間の部屋は1行にまとめ、新しい日を上にする", () => {
    const days = usageDays(
      [
        entry({ room: "B201" }),
        entry({ room: "B202" }),
        entry({ date: "2026-12-11", group_name: "LOCK" }),
      ],
      "genre",
    );
    assert.equal(days[0][0], "2026-12-11");
    assert.deepEqual(days[1][1][0].rooms, ["B201", "B202"]);
  });
});
