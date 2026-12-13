/**
 * 施設の予約表の画像 (SPEC.md §6.11 / §5.3 / v1.70)
 *
 * 画像は Storage の非公開の入れ物、表 `reservation_sheets` には
 * 「どの月の・どの所在の画像か」だけを持つ。ここは画面から使う純粋な関数。
 */

import type { DateString } from "./types";

export const RESERVATION_SHEET_BUCKET = "reservation-sheets";

/** アップロード前に縮める長辺 (px)。施設の一覧の小さな字が読める大きさ */
export const RESERVATION_SHEET_MAX_EDGE = 1600;

/** 署名付きURLの有効時間 (秒)。職員に見せている間に切れない長さ */
export const RESERVATION_SHEET_URL_SECONDS = 60 * 60;

export interface ReservationSheet {
  id: string;
  month: DateString;
  sections: string[];
  path: string;
  caption: string;
  sort_order: number;
  width: number | null;
  height: number | null;
  created_at: string;
}

/**
 * 予定の場所の文字から、写っているはずの所在を引く。
 *
 * 場所は部屋の名前か、まとめた練習なら「・」でつないだ部屋の名前
 * (lib/events.ts の mergeSameTimeGenreEvents)。部屋の名前そのものにも
 * 「・」が入る (展示・多目的室) ので、区切りで割らずに、名前が区切りの
 * 境目に収まっているかで見る。サークルイベントの自由な場所は何も返さない。
 */
export function sectionsForLocation(
  location: string,
  rooms: readonly { name: string; section: string }[],
): string[] {
  const text = location.trim();
  if (text === "") return [];
  const sections: string[] = [];
  // rooms は部屋の並び順 (useRooms) のまま渡す
  for (const room of rooms) {
    if (!containsRoomName(text, room.name)) continue;
    if (!sections.includes(room.section)) sections.push(room.section);
  }
  return sections;
}

function containsRoomName(location: string, name: string): boolean {
  if (name === "") return false;
  return (
    location === name ||
    location.startsWith(`${name}・`) ||
    location.endsWith(`・${name}`) ||
    location.includes(`・${name}・`)
  );
}

/** その所在のどれかが写っている画像を、並び順で */
export function sheetsForSections(
  sheets: readonly ReservationSheet[],
  sections: readonly string[],
): ReservationSheet[] {
  return sortSheets(sheets.filter((sheet) => sheet.sections.some((s) => sections.includes(s))));
}

export function sortSheets(sheets: readonly ReservationSheet[]): ReservationSheet[] {
  return [...sheets].sort(
    (a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at),
  );
}

/** Storage の中のパス。月ごとのフォルダに分ける */
export function sheetPath(month: DateString, id: string): string {
  return `${month}/${id}.jpg`;
}

/** 長辺を maxEdge に収める大きさ。小さい画像は大きくしない */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number = RESERVATION_SHEET_MAX_EDGE,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * 1つ上・下へ動かした並び。sort_order は 0 から振り直す
 * (同じ値が並んでいると入れ替えても順が変わらないため)。
 */
export function moveSheet(
  sheets: readonly ReservationSheet[],
  id: string,
  direction: -1 | 1,
): { id: string; sort_order: number }[] {
  const ordered = sortSheets(sheets);
  const index = ordered.findIndex((sheet) => sheet.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= ordered.length) {
    return ordered.map((sheet, i) => ({ id: sheet.id, sort_order: i }));
  }
  [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
  return ordered.map((sheet, i) => ({ id: sheet.id, sort_order: i }));
}

/** 予約表の窓の見出し。「フレスコ 1月の予約表」 */
export function sheetViewerTitle(sections: readonly string[], month: DateString): string {
  const monthNumber = Number(month.slice(5, 7));
  const place = sections.join("・");
  return `${place ? `${place} ` : ""}${monthNumber}月の予約表`;
}
