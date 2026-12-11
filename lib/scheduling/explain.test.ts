import assert from "node:assert/strict";
import { test } from "node:test";

import { explainSlot } from "./explain";
import type { PlanInput, PlanResult, PlanSettings } from "./types";

const baseSettings: PlanSettings = {
  maybeWeight: 0.5,
  genreWeights: [1, 0.7, 0.5],
  maxPerDay: 2,
  sameRoomBonus: 2,
  roomWeights: { 5: 1.2, 6: 0.8 }, // 5: リハーサル室(広い), 6: 控室136(狭い)
  fairnessWeight: 1,
  fairnessTarget: 0.6,
  minBigPerGenre: 1,
  minPeople: 0,
  timeLimitSeconds: 25,
  perGenre: 1,
};

test("explainSlot: 割当コマの比較・重なり・同部屋連続・制約理由を正しく計算する", () => {
  const input: PlanInput = {
    genres: [
      { id: 1, code: "BREAK" },
      { id: 2, code: "HIPHOP" },
      { id: 3, code: "JAZZ" },
      { id: 4, code: "LOCK" },
    ],
    candidates: [
      { id: "c1", date: "2027-01-20", section: "会館", roomId: 5, startTime: "16:20", endTime: "17:50" },
      { id: "c2", date: "2027-01-20", section: "会館", roomId: 5, startTime: "18:00", endTime: "19:30" },
      { id: "c3", date: "2027-01-20", section: "会館", roomId: 6, startTime: "18:00", endTime: "19:30" },
      { id: "c4", date: "2027-01-20", section: "会館", roomId: 6, startTime: "19:40", endTime: "21:10" },
      { id: "c5", date: "2027-01-21", section: "会館", roomId: 6, startTime: "18:00", endTime: "19:30" },
    ],
    members: [
      // BREAK(1) 1ジャン 2人 + HIPHOP 兼任 1人
      { id: "m1", name: "a", genres: [1] },
      { id: "m2", name: "b", genres: [1, 2] },
      // HIPHOP(2) 1ジャン 1人 (同時刻の LOCK に流れるため BREAK と重ならない想定) + BREAK(1) に流れる人
      { id: "m3", name: "c", genres: [2] },
      // JAZZ(3) は c3 で同時刻に入っているので c2 では「同じ時間の別部屋にあり」
      { id: "m4", name: "d", genres: [3] },
      // LOCK(4) は 18:00 で BREAK(1) と重なる 2ジャン部員
      { id: "m5", name: "e", genres: [3, 4] },
      { id: "m6", name: "f", genres: [4] },
    ],
    answers: {
      m1: { "2027-01-20|16:20-17:50": "ok", "2027-01-20|18:00-19:30": "ok" },
      m2: { "2027-01-20|18:00-19:30": "maybe" },
      m3: { "2027-01-20|18:00-19:30": "ok" },
      m4: { "2027-01-20|18:00-19:30": "ok" },
      m5: { "2027-01-20|18:00-19:30": "ok" },
      m6: { "2027-01-20|18:00-19:30": "ok" },
    },
  };

  const result: PlanResult = {
    status: "optimal",
    elapsedMs: 10,
    size: { variables: 20, constraints: 10 },
    perGenre: [
      { genreId: 1, slots: 2, expected: 2.5 },
      { genreId: 2, slots: 1, expected: 1.5 },
      { genreId: 3, slots: 1, expected: 2 },
      { genreId: 4, slots: 1, expected: 1 },
    ],
    assignments: [
      { candidateId: "c1", genreId: 1, ok: 1, maybe: 0, lostToOverlap: 0, belowMin: false },
      { candidateId: "c2", genreId: 1, ok: 1, maybe: 1, lostToOverlap: 0, belowMin: false },
      { candidateId: "c3", genreId: 3, ok: 2, maybe: 0, lostToOverlap: 0, belowMin: false },
      { candidateId: "c4", genreId: 4, ok: 1, maybe: 0, lostToOverlap: 0, belowMin: false },
      { candidateId: "c5", genreId: 2, ok: 1, maybe: 0, lostToOverlap: 0, belowMin: false },
    ],
  };

  const exp = explainSlot(input, baseSettings, result, "c2");
  assert.equal(exp.assignedGenreCode, "BREAK");
  assert.equal(exp.isBigRoom, true);
  assert.equal(exp.roomName, "リハーサル室");

  const byCode = new Map(exp.genres.map((g) => [g.code, g]));

  // BREAK: m1(ok, 1ジャン) + m2(maybe, 1ジャン) -> ok=1, maybe=1, mainOk=1, weighted=(1+0.5)*1.2=1.8
  const brk = byCode.get("BREAK")!;
  assert.equal(brk.isAssigned, true);
  assert.equal(brk.ok, 1);
  assert.equal(brk.maybe, 1);
  assert.equal(brk.mainOk, 1);
  assert.ok(Math.abs(brk.weightedScore - 1.8) < 1e-6);
  assert.equal(brk.sameRoomAdjacent, true);
  assert.ok(brk.positives.includes("前後のコマと同じ部屋"));
  assert.ok(brk.positives.includes("広い部屋 ×1.2"));

  // JAZZ: 同時刻の c3 に入っているので blocker
  const jazz = byCode.get("JAZZ")!;
  assert.equal(jazz.sameTimeElsewhere, true);
  assert.ok(jazz.blockers.includes("同じ時間の別部屋にあり"));

  // LOCK: m5(3->4) は c3 の JAZZ に流れるので lostToOverlap=1、m6 は残る (ok=1)
  // また 19:40 の c4 にいるので同じ時間ではなく、隣り合うので連続はする
  const lock = byCode.get("LOCK")!;
  assert.equal(lock.rawOk, 2);
  assert.equal(lock.lostToOverlap, 1);
  assert.equal(lock.ok, 1);
  assert.ok(lock.penalties.includes("重なり −1人"));

  // summary に割り当てジャンルと日時が含まれる
  assert.match(exp.summary, /BREAK/);
  assert.match(exp.summary, /リハーサル室/);

  // 16:20(c1) を選ぶと、c4 にいる LOCK は間に 18:00 を挟むので breaksContiguity=true
  const expC1 = explainSlot(input, baseSettings, result, "c1");
  const lockAtC1 = expC1.genres.find((g) => g.code === "LOCK")!;
  assert.equal(lockAtC1.breaksContiguity, true);
  assert.ok(lockAtC1.blockers.includes("同日の他コマと連続しない"));
});

test("explainSlot: 空きコマの説明を返す", () => {
  const input: PlanInput = {
    genres: [
      { id: 1, code: "BREAK" },
      { id: 2, code: "HIPHOP" },
    ],
    candidates: [
      { id: "c1", date: "2027-01-20", section: "会館", roomId: 6, startTime: "16:20", endTime: "17:50" },
      { id: "c2", date: "2027-01-20", section: "会館", roomId: 6, startTime: "18:00", endTime: "19:30" },
      { id: "c3", date: "2027-01-20", section: "会館", roomId: 6, startTime: "19:40", endTime: "21:10" },
    ],
    members: [
      { id: "m1", name: "a", genres: [1] },
      { id: "m2", name: "b", genres: [2] },
    ],
    answers: {},
  };
  const settings: PlanSettings = { ...baseSettings, perGenre: 1 };
  const result: PlanResult = {
    status: "optimal",
    elapsedMs: 5,
    size: { variables: 6, constraints: 6 },
    perGenre: [
      { genreId: 1, slots: 1, expected: 0 },
      { genreId: 2, slots: 1, expected: 0 },
    ],
    assignments: [
      { candidateId: "c1", genreId: 1, ok: 0, maybe: 0, lostToOverlap: 0, belowMin: false },
      { candidateId: "c2", genreId: 2, ok: 0, maybe: 0, lostToOverlap: 0, belowMin: false },
    ],
  };

  const exp = explainSlot(input, settings, result, "c3");
  assert.equal(exp.assignedGenreId, null);
  assert.equal(exp.assignedGenreCode, null);
  assert.match(exp.summary, /空きです/);
});
