import { addDays } from "@/lib/time";
import type { DateString } from "@/lib/types";

/**
 * 締切のあとのジャンルの確認 (SPEC.md §6.7.2 / §6.7.9)
 *
 * 「終わったらジャンルを確認」を付けた締切の**翌日から2週間**、答えるまで起動時に聞く。
 * 答えた印は端末に持つ。締切の日を変えたらもう一度聞けるよう、日付も印に入れる。
 */
export const GENRE_CHECK_DAYS = 14;

export interface GenreCheckDeadline {
  id: string;
  title: string;
  due_date: DateString;
}

/** 今日聞く対象になる締切の日の範囲 (両端を含む) */
export function genreCheckRange(today: DateString): { from: DateString; to: DateString } {
  return { from: addDays(today, -GENRE_CHECK_DAYS), to: addDays(today, -1) };
}

export function genreCheckKey(deadline: GenreCheckDeadline): string {
  return `${deadline.id}:${deadline.due_date}`;
}

/** まだ答えていないもの。締切の新しい順 */
export function pendingGenreChecks(
  deadlines: readonly GenreCheckDeadline[],
  answered: readonly string[],
  today: DateString,
): GenreCheckDeadline[] {
  const { from, to } = genreCheckRange(today);
  return deadlines
    .filter((d) => d.due_date >= from && d.due_date <= to && !answered.includes(genreCheckKey(d)))
    .sort((a, b) => b.due_date.localeCompare(a.due_date));
}

const storageKey = (userId: string) => `genre-check-answered:${userId}`;

export function readAnsweredGenreChecks(userId: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(userId)) ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** 重なって出ていた締切もまとめて答えたことにする (1回の確認で足りるため) */
export function saveAnsweredGenreChecks(
  userId: string,
  deadlines: readonly GenreCheckDeadline[],
): void {
  try {
    const next = new Set([...readAnsweredGenreChecks(userId), ...deadlines.map(genreCheckKey)]);
    localStorage.setItem(storageKey(userId), JSON.stringify([...next].slice(-30)));
  } catch {}
}
