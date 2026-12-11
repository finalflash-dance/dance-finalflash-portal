import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { GENRE_COLORS, SLOT_CLAIMED_COLOR } from "./constants";
import { eventColor, eventFilterKey, eventShortLabel } from "./event-display";
import { numberColor } from "./numbers";
import type { MyEvent } from "./types";

const claimBase: MyEvent = {
  kind: "claim",
  sourceId: "c1",
  sourceIds: ["c1"],
  date: "2026-12-10",
  startTime: "18:00",
  endTime: "19:30",
  title: "空き申請",
  location: "控室136",
  numberId: null,
  genreCode: null,
};

describe("event-display for claims", () => {
  it("ジャンル練の空き申請はジャンル色・短縮名・ジャンルフィルタキーになる", () => {
    const event: MyEvent = {
      ...claimBase,
      title: "BREAK練(空き申請)",
      genreCode: "BREAK",
      claimUsageType: "genre",
      genreId: 1,
    };
    assert.deepEqual(eventColor(event), GENRE_COLORS.BREAK);
    assert.equal(eventShortLabel(event), "BREAK空");
    assert.equal(eventFilterKey(event), "genre:BREAK");
  });

  it("参加中のナンバー練空き申請はナンバー色・ナンバー名・ナンバーフィルタキーになる", () => {
    const event: MyEvent = {
      ...claimBase,
      title: "秋ナンバー(空き申請)",
      numberId: "num-1",
      claimUsageType: "number",
    };
    assert.deepEqual(eventColor(event), numberColor("num-1"));
    assert.equal(eventShortLabel(event), "秋ナンバー");
    assert.equal(eventFilterKey(event), "number:num-1");
  });

  it("マスク済みのナンバー練空き申請は既定色・ナンバー練・claimフィルタキーになる", () => {
    const event: MyEvent = {
      ...claimBase,
      title: "ナンバー練(空き申請)",
      numberId: null,
      claimUsageType: "number",
    };
    assert.deepEqual(eventColor(event), SLOT_CLAIMED_COLOR);
    assert.equal(eventShortLabel(event), "ナンバー練");
    assert.equal(eventFilterKey(event), "claim");
  });

  it("legacyの空き申請は既定色・空き・claimフィルタキーになる", () => {
    const event: MyEvent = {
      ...claimBase,
      title: "空き申請(基礎練)",
      claimUsageType: "legacy",
    };
    assert.deepEqual(eventColor(event), SLOT_CLAIMED_COLOR);
    assert.equal(eventShortLabel(event), "空き");
    assert.equal(eventFilterKey(event), "claim");
  });
});
