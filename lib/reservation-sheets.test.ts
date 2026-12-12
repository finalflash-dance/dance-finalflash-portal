import assert from "node:assert/strict";
import { test } from "node:test";

import {
  fitWithin,
  moveSheet,
  sectionsForLocation,
  sheetPath,
  sheetsForSections,
  sheetViewerTitle,
  type ReservationSheet,
} from "./reservation-sheets";
import type { Room } from "./types";

const rooms: Room[] = [
  { id: 1, name: "スタジオ101(7号館)", section: "7号館", sort_order: 1 },
  { id: 2, name: "練習室1(フレスコ)", section: "フレスコ", sort_order: 2 },
  { id: 4, name: "展示・多目的室(フレスコ)", section: "フレスコ", sort_order: 4 },
  { id: 5, name: "リハーサル室", section: "講堂", sort_order: 5 },
  { id: 8, name: "控室131", section: "講堂", sort_order: 8 },
];

test("部屋の名前から所在を引く", () => {
  assert.deepEqual(sectionsForLocation("スタジオ101(7号館)", rooms), ["7号館"]);
  assert.deepEqual(sectionsForLocation("リハーサル室・控室131", rooms), ["講堂"]);
});

test("名前に「・」が入る部屋も引ける", () => {
  assert.deepEqual(sectionsForLocation("展示・多目的室(フレスコ)", rooms), ["フレスコ"]);
  assert.deepEqual(sectionsForLocation("練習室1(フレスコ)・展示・多目的室(フレスコ)", rooms), ["フレスコ"]);
});

test("所在をまたぐ場所は両方、部屋の並び順で", () => {
  assert.deepEqual(sectionsForLocation("リハーサル室・スタジオ101(7号館)", rooms), ["7号館", "講堂"]);
});

test("部屋でない場所は何も返さない", () => {
  assert.deepEqual(sectionsForLocation("八王子駅前", rooms), []);
  assert.deepEqual(sectionsForLocation("", rooms), []);
  assert.deepEqual(sectionsForLocation("控室", rooms), []);
});

const sheet = (id: string, sections: string[], sort_order: number, created_at = "2026-12-12T00:00:00Z"): ReservationSheet => ({
  id,
  month: "2027-01-01",
  sections,
  path: sheetPath("2027-01-01", id),
  caption: "",
  sort_order,
  width: null,
  height: null,
  created_at,
});

test("所在で絞り、並び順で返す", () => {
  const sheets = [sheet("b", ["講堂", "7号館"], 1), sheet("a", ["フレスコ"], 0), sheet("c", ["講堂"], 0, "2026-12-12T01:00:00Z")];
  assert.deepEqual(sheetsForSections(sheets, ["講堂"]).map((s) => s.id), ["c", "b"]);
  assert.deepEqual(sheetsForSections(sheets, ["アリーナ"]), []);
});

test("並べ替えは振り直す", () => {
  const sheets = [sheet("a", ["講堂"], 0), sheet("b", ["講堂"], 0, "2026-12-12T01:00:00Z"), sheet("c", ["講堂"], 0, "2026-12-12T02:00:00Z")];
  assert.deepEqual(moveSheet(sheets, "b", -1), [
    { id: "b", sort_order: 0 },
    { id: "a", sort_order: 1 },
    { id: "c", sort_order: 2 },
  ]);
  assert.deepEqual(moveSheet(sheets, "c", 1).map((s) => s.id), ["a", "b", "c"]);
});

test("長辺を収め、小さい画像は大きくしない", () => {
  assert.deepEqual(fitWithin(1170, 2532), { width: 739, height: 1600 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
});

test("見出し", () => {
  assert.equal(sheetViewerTitle(["フレスコ"], "2027-01-01"), "フレスコ 1月の予約表");
  assert.equal(sheetViewerTitle(["7号館", "講堂"], "2027-12-01"), "7号館・講堂 12月の予約表");
});
