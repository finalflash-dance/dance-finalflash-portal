import { OFF_ROSTER_ROLES } from "@/lib/constants";
import { dbErrorMessage } from "@/lib/error-message";
import { isMissingRelation } from "@/lib/schema-errors";
import type { DateString } from "@/lib/types";

export interface GenreAudienceMember {
  userId: string;
  username: string;
}

/**
 * そのジャンルを1〜3ジャンに持つ現役 (SPEC §6.4.2)。
 *
 * 公式練・スタ練の参加者と、公式練を空きにしたときのお知らせの宛先 (v1.82) で
 * 共用する。**条件を2か所に持たない**ため関数を1つにしてある。
 * 対象期 (`generations`) が `null` なら期を問わない。
 *
 * 2/3ジャンは**練習の日のもの**を見る (v1.32.5)。カレンダー (v1.31.9) と
 * 出欠の書き込み条件 (mod_att, 0023) と同じ判定にする。
 */
export async function loadGenreAudience(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  genreId: number,
  generations: number[] | null,
  date: DateString,
): Promise<{ people: GenreAudienceMember[]; error?: string }> {
  let { data: subgenres, error: periodError } = await supabase
    .from("user_subgenre_periods")
    .select("user_id")
    .eq("genre_id", genreId)
    .lte("from_date", date)
    .or(`to_date.is.null,to_date.gte.${date}`);
  // 0022 を流していない DB では期間の表が無い (v1.49)。今の2/3ジャンで見る (前のやり方)
  if (isMissingRelation(periodError)) {
    ({ data: subgenres, error: periodError } = await supabase
      .from("user_subgenres")
      .select("user_id")
      .eq("genre_id", genreId));
  }
  const subIds = ((subgenres ?? []) as { user_id: string }[]).map(
    (row) => row.user_id,
  );

  const filter = subIds.length
    ? `main_genre_id.eq.${genreId},user_id.in.(${subIds.join(",")})`
    : `main_genre_id.eq.${genreId}`;

  // 現役だけ。閲覧のみ (v1.30) はジャンルを持っていても参加者に出さない
  const { data, error } = await supabase
    .from("profiles")
    .select("user_id, username, generation")
    .not("role", "in", OFF_ROSTER_ROLES)
    .or(filter);

  if (error) {
    return { people: [], error: dbErrorMessage("参加者を取得できませんでした", error) };
  }

  return {
    people: (
      (data ?? []) as { user_id: string; username: string; generation: number }[]
    )
      // 対象期の判定は JS 側で。配列の包含は件数が少なく、条件が読みやすい
      .filter((row) => generations === null || generations.includes(row.generation))
      .map((row) => ({ userId: row.user_id, username: row.username })),
  };
}
