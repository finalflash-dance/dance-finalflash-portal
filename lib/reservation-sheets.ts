/**
 * 施設の予約表の画像 (SPEC.md §6.11 / §5.3 / v1.70)
 *
 * 画像は Storage の非公開の入れ物、表 `reservation_sheets` には
 * 「どの月の・どの所在の画像か」だけを持つ。ここは画面から使う純粋な関数。
 */

import { endOfMonth, startOfMonth } from "./time";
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
  /** 写っている最初の日・最後の日 (v1.72)。null はその月のどの日にも出す */
  date_from: DateString | null;
  date_to: DateString | null;
  created_at: string;
}

/** 表から読む列 (v1.72 で写っている日を足した) */
export const RESERVATION_SHEET_COLUMNS =
  "id, month, sections, path, caption, sort_order, width, height, date_from, date_to, created_at";

/** その日の予定に出す画像か (v1.72)。写っている日が無い画像は月のどの日にも出す */
export function sheetCoversDate(
  sheet: Pick<ReservationSheet, "date_from" | "date_to">,
  date: DateString,
): boolean {
  if (sheet.date_from && date < sheet.date_from) return false;
  if (sheet.date_to && date > sheet.date_to) return false;
  return true;
}

/** 一覧に出す「写っている日」。「1/6〜1/11」「1/21」「1/6から」「月全体」 */
export function sheetDateLabel(sheet: Pick<ReservationSheet, "date_from" | "date_to">): string {
  const short = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  const { date_from: from, date_to: to } = sheet;
  if (from && to) return from === to ? short(from) : `${short(from)}〜${short(to)}`;
  if (from) return `${short(from)}から`;
  if (to) return `${short(to)}まで`;
  return "月全体";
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

// ---------- CSV と一緒に入れる (v1.80) ----------

/** 1枚の画像を「どの月の・どの所在の・いつからいつまで」として登録するか */
export interface SheetSpan {
  month: DateString;
  sections: string[];
  /** 空文字はその月のどの日にも出す */
  dateFrom: string;
  dateTo: string;
}

export interface SheetSourceRow {
  /** どの CSV の行か。手で足した行は null */
  fileId: string | null;
  /** CSV の image 列。何枚目のスクショか */
  image: number | null;
  /** 日付と部屋が決まっている行だけを渡す */
  date: DateString;
  section: string;
}

/**
 * 予約の行から、何枚目の画像に何が写っているかを組み立てる。鍵は 1 からの枚数。
 *
 * - CSV が複数あるときは、2つ目の CSV の「1枚目」を、1つ目の最後の画像の次に数える
 * - image 列の無い CSV は、1つで画像1枚とみなす
 * - 月をまたぐ画像は月ごとに分ける (表は月ごとに持つ。§5.3)
 */
export function sheetSpansFromRows(
  rows: readonly SheetSourceRow[],
): Map<number, SheetSpan[]> {
  const byFile = new Map<string, SheetSourceRow[]>();
  for (const row of rows) {
    if (row.fileId === null) continue;
    const list = byFile.get(row.fileId);
    if (list) list.push(row);
    else byFile.set(row.fileId, [row]);
  }

  const result = new Map<number, SheetSpan[]>();
  let offset = 0;
  for (const list of byFile.values()) {
    const numbered = list.some((row) => row.image !== null);
    let last = 1;
    for (const row of list) {
      // 番号のある CSV で番号の抜けた行は、どの画像か決められないので使わない
      if (numbered && row.image === null) continue;
      const image = row.image ?? 1;
      last = Math.max(last, image);
      addToSpans(result, offset + image, row);
    }
    offset += last;
  }
  for (const spans of result.values()) {
    spans.sort((a, b) => a.month.localeCompare(b.month));
  }
  return result;
}

function addToSpans(result: Map<number, SheetSpan[]>, image: number, row: SheetSourceRow) {
  const month = startOfMonth(row.date);
  const spans = result.get(image) ?? [];
  result.set(image, spans);
  const span = spans.find((s) => s.month === month);
  if (!span) {
    spans.push({ month, sections: [row.section], dateFrom: row.date, dateTo: row.date });
    return;
  }
  if (!span.sections.includes(row.section)) span.sections.push(row.section);
  if (row.date < span.dateFrom) span.dateFrom = row.date;
  if (row.date > span.dateTo) span.dateTo = row.date;
}

/** 登録できる形か。所在が1つ以上あり、日がその月の中で前後していない */
export function isSpanReady(span: SheetSpan): boolean {
  const { month, dateFrom, dateTo } = span;
  if (span.sections.length === 0) return false;
  if (dateFrom && (dateFrom < month || dateFrom > endOfMonth(month))) return false;
  if (dateTo && (dateTo < month || dateTo > endOfMonth(month))) return false;
  return !(dateFrom && dateTo && dateFrom > dateTo);
}

/** どの画像にも写っていない予約の日 (重なりなし・日付順)。載せ忘れに気づくため */
export function datesWithoutSheet(
  rows: readonly Pick<SheetSourceRow, "date" | "section">[],
  spans: readonly SheetSpan[],
): DateString[] {
  const missing = new Set<DateString>();
  for (const row of rows) {
    const covered = spans.some(
      (span) =>
        span.month === startOfMonth(row.date) &&
        span.sections.includes(row.section) &&
        sheetCoversDate(
          { date_from: span.dateFrom || null, date_to: span.dateTo || null },
          row.date,
        ),
    );
    if (!covered) missing.add(row.date);
  }
  return [...missing].sort();
}
