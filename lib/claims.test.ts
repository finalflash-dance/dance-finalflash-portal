import assert from "node:assert/strict";
import { test } from "node:test";

import {
  claimChoices,
  claimDisplayLabel,
  claimTitle,
  claimVisibleNote,
  freeRanges,
  validateClaim,
  validateClaimTarget,
  type ClaimInfo,
} from "./claims";

function sampleClaim(overrides: Partial<ClaimInfo> = {}): ClaimInfo {
  return {
    id: "c-1",
    userId: "u-1",
    username: "22BREAKたろう",
    startTime: "18:30",
    endTime: "19:30",
    purpose: null,
    ...overrides,
  };
}

test("同じ部屋・同じ日の別コマにある申請とも時間帯重複を弾く", () => {
  const slot = { startTime: "18:00", endTime: "21:00" };
  const roomClaims = [
    sampleClaim({ id: "c-other", startTime: "19:00", endTime: "20:00" }),
  ];

  const ng = validateClaim(slot, roomClaims, "18:30", "19:30");
  assert.equal(ng.ok, false);

  const okBefore = validateClaim(slot, roomClaims, "18:00", "19:00");
  assert.equal(okBefore.ok, true);

  const okAfter = validateClaim(slot, roomClaims, "20:00", "21:00");
  assert.equal(okAfter.ok, true);

  assert.deepEqual(freeRanges(slot, roomClaims), [
    { startTime: "18:00", endTime: "19:00" },
    { startTime: "20:00", endTime: "21:00" },
  ]);
});

test("ジャンル練は自分の1・2・3ジャンのみ許可する", () => {
  const myGenres = [
    { id: 1, code: "BREAK" as const },
    { id: 2, code: "HIPHOP" as const },
  ];

  assert.equal(
    validateClaimTarget({ usageType: "genre", genreId: 1 }, myGenres, []).ok,
    true,
  );
  assert.equal(
    validateClaimTarget({ usageType: "genre", genreId: 2 }, myGenres, []).ok,
    true,
  );
  assert.equal(
    validateClaimTarget({ usageType: "genre", genreId: 3 }, myGenres, []).ok,
    false,
  );
  assert.equal(
    validateClaimTarget({ usageType: "genre", genreId: null }, myGenres, []).ok,
    false,
  );
});

test("ナンバー練は参加中のナンバーのみ許可する", () => {
  const myNumbers = [{ id: "num-1", name: "22・23テストナンバー" }];

  assert.equal(
    validateClaimTarget(
      { usageType: "number", numberId: "num-1" },
      [],
      myNumbers,
    ).ok,
    true,
  );
  assert.equal(
    validateClaimTarget(
      { usageType: "number", numberId: "num-other" },
      [],
      myNumbers,
    ).ok,
    false,
  );
  assert.equal(
    validateClaimTarget({ usageType: "number", numberId: "num-1" }, [], []).ok,
    false,
  );
});

test("非参加者のナンバー練は名前もメモも伏せる", () => {
  const maskedClaim = sampleClaim({
    usageType: "number",
    numberId: "num-secret",
    numberName: "極秘ナンバー",
    numberMasked: true,
    purpose: "フリ入れ・ネタバレあり",
  });
  assert.equal(claimDisplayLabel(maskedClaim), "ナンバー練");
  assert.equal(claimVisibleNote(maskedClaim), null);

  const memberClaim = sampleClaim({
    usageType: "number",
    numberId: "num-secret",
    numberName: "極秘ナンバー",
    numberMasked: false,
    purpose: "フリ入れ",
  });
  assert.equal(claimDisplayLabel(memberClaim), "極秘ナンバー");
  assert.equal(claimVisibleNote(memberClaim), "フリ入れ");

  const genreClaim = sampleClaim({
    usageType: "genre",
    genreId: 1,
    genreCode: "BREAK",
    purpose: "基礎練",
  });
  assert.equal(claimDisplayLabel(genreClaim), "BREAK練");
  assert.equal(claimVisibleNote(genreClaim), "基礎練");

  const legacyClaim = sampleClaim({
    usageType: "legacy",
    purpose: "自主練",
  });
  assert.equal(claimDisplayLabel(legacyClaim), "自主練");
});

test("バトル・セッション会のボタンは、申請できる人にだけ出す", () => {
  assert.deepEqual(claimChoices(false).map((c) => c.usageType), ["genre", "number"]);
  assert.deepEqual(
    claimChoices(true).map((c) => c.usageType),
    ["genre", "number", "battle", "session"],
  );
});

test("バトル・セッション会は対象を選ばずに申請でき、用途の名前で出す", () => {
  assert.deepEqual(validateClaimTarget({ usageType: "battle" }, [], []), { ok: true });
  assert.equal(claimDisplayLabel(sampleClaim({ usageType: "battle", purpose: "新歓" })), "バトル");
  assert.equal(claimTitle(sampleClaim({ usageType: "session" })), "セッション会(空き申請)");
  assert.equal(claimTitle(sampleClaim({ usageType: "legacy", purpose: "自主練" })), "自主練");
});
