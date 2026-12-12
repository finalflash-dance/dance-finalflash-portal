import type { DateString } from "@/lib/types";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * ホームのアドレスが指している日 (SPEC.md §6.7.13 / v1.69)。
 *
 * ホームは日を選ぶたびに `history.replaceState` で `?date=` だけを書き換える。
 * 戻るで着いたとき、Next は書き換える前の描画 (前に月を行き来して読み直した日など) を出すことがあり、
 * 設定から戻るとカレンダーが 10/1 になっていた。描いたあとでアドレスの日付 (無ければ今日) に合わせ直す。
 */
export function homeDateFromSearch(search: string, today: DateString): DateString {
  const value = new URLSearchParams(search).get("date");
  return value && DATE_PATTERN.test(value) ? value : today;
}

/** 読み込んだ範囲の中か。外なら、その日を中心に読み直す */
export function isInRange(date: DateString, rangeStart: DateString, rangeEnd: DateString): boolean {
  return date >= rangeStart && date <= rangeEnd;
}
