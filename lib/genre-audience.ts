import { OFF_ROSTER_ROLES } from "@/lib/constants";
import { dbErrorMessage } from "@/lib/error-message";
import { isMissingRelation } from "@/lib/schema-errors";
import type { DateString } from "@/lib/types";

export interface GenreAudienceMember {
  userId: string;
  username: string;
}

/** 期間ぶんの名簿の1人。いつの2・3ジャンかは `subgenrePeriods` が持つ */
interface RosterMember extends GenreAudienceMember {
  generation: number;
  /** 1ジャンか。1ジャンは日付で変わらない */
  isMain: boolean;
  /** そのジャンルを2・3ジャンに持つ期間 */
  subgenrePeriods: SubgenrePeriod[];
}

interface SubgenrePeriod {
  from: DateString | null;
  to: DateString | null;
}

const LOAD_ERROR = "参加者を取得できませんでした";

/**
 * そのジャンルを1〜3ジャンに持つ現役 (SPEC §6.4.2)。
 *
 * 公式練・スタ練の参加者と、公式練を空きにしたときのお知らせの宛先 (v1.82) で
 * 共用する。**条件を2か所に持たない**ため、このファイルにだけ置く。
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
  const { roster, error } = await loadGenreRoster(supabase, genreId, date, date);
  if (error) return { people: [], error };
  return { people: audienceOn(roster, generations, date) };
}

/**
 * from〜to のどこかでそのジャンルを持つ現役。何日ぶんもまとめて見るときに使い、
 * 日ごとの参加者は `audienceOn` で取り出す (日の数だけ DB に聞かない。v1.96)
 */
export async function loadGenreRoster(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  genreId: number,
  from: DateString,
  to: DateString,
): Promise<{ roster: RosterMember[]; error?: string }> {
  let { data: subgenres, error: periodError } = await supabase
    .from("user_subgenre_periods")
    .select("user_id, from_date, to_date")
    .eq("genre_id", genreId)
    .lte("from_date", to)
    .or(`to_date.is.null,to_date.gte.${from}`);
  // 0022 を流していない DB では期間の表が無い (v1.49)。今の2/3ジャンで見る (前のやり方)
  if (isMissingRelation(periodError)) {
    ({ data: subgenres, error: periodError } = await supabase
      .from("user_subgenres")
      .select("user_id")
      .eq("genre_id", genreId));
  }
  // 読めないまま進むと、2・3ジャンの人だけが抜けた名簿になる (v1.96)
  if (periodError) {
    return { roster: [], error: dbErrorMessage(LOAD_ERROR, periodError) };
  }

  const periods = new Map<string, SubgenrePeriod[]>();
  for (const row of (subgenres ?? []) as {
    user_id: string;
    from_date?: DateString;
    to_date?: DateString | null;
  }[]) {
    const list = periods.get(row.user_id) ?? [];
    list.push({ from: row.from_date ?? null, to: row.to_date ?? null });
    periods.set(row.user_id, list);
  }

  const filter = periods.size
    ? `main_genre_id.eq.${genreId},user_id.in.(${[...periods.keys()].join(",")})`
    : `main_genre_id.eq.${genreId}`;

  // 現役だけ。閲覧のみ (v1.30) はジャンルを持っていても参加者に出さない
  const { data, error } = await supabase
    .from("profiles")
    .select("user_id, username, generation, main_genre_id")
    .not("role", "in", OFF_ROSTER_ROLES)
    .or(filter);

  if (error) return { roster: [], error: dbErrorMessage(LOAD_ERROR, error) };

  return {
    roster: (
      (data ?? []) as {
        user_id: string;
        username: string;
        generation: number;
        main_genre_id: number | null;
      }[]
    ).map((row) => ({
      userId: row.user_id,
      username: row.username,
      generation: row.generation,
      isMain: row.main_genre_id === genreId,
      subgenrePeriods: periods.get(row.user_id) ?? [],
    })),
  };
}

/** 名簿のうち、その日の練習の参加者。対象期の判定も JS 側でする (件数が少なく、条件が読みやすい) */
export function audienceOn(
  roster: readonly RosterMember[],
  generations: number[] | null,
  date: DateString,
): GenreAudienceMember[] {
  return roster
    .filter(
      (member) =>
        (generations === null || generations.includes(member.generation)) &&
        (member.isMain ||
          member.subgenrePeriods.some(
            ({ from, to }) => (from === null || from <= date) && (to === null || date <= to),
          )),
    )
    .map(({ userId, username }) => ({ userId, username }));
}
