import { OFF_ROSTER_ROLES, isActiveMember } from "@/lib/constants";
import { isMissingRelation } from "@/lib/schema-errors";
import { showcaseName, type ShowcaseEventKind } from "@/lib/showcase-events";
import type { DateString, Role } from "@/lib/types";

/**
 * ジャンルショーケースの枠・部門長・コレオ (SPEC.md §3.10 / v1.97)
 *
 * できることの判定は DB の RLS (0045) が正。ここは画面のボタンを出すかどうかに使い、
 * **同じ条件**にする (is_genre_lead / can_edit_showcase_practice)。
 */

export interface ShowcasePerson {
  userId: string;
  username: string;
}

/** 枠 (行事 × ジャンル)。「出ない」にしたジャンルは入れない */
export interface Showcase {
  id: string;
  genreId: number;
  /** 「追いコン BREAK」 */
  name: string;
  /** 本番の日。コレオが練習を扱えるのはこの日まで */
  performanceDate: DateString;
  choreographers: ShowcasePerson[];
}

export interface GenreLead extends ShowcasePerson {
  genreId: number;
}

/** 見ている人。部門長のジャンルは本人のぶんだけ */
export interface ShowcaseViewer {
  userId: string;
  role: Role | null;
  leadGenreIds: readonly number[];
}

/** そのジャンルの部門長か。3役はどのジャンルでも同じことができる */
export function isGenreLead(viewer: ShowcaseViewer, genreId: number): boolean {
  if (viewer.role === "admin") return true;
  return (
    viewer.role !== null && isActiveMember(viewer.role) && viewer.leadGenreIds.includes(genreId)
  );
}

export function isChoreographer(showcase: Showcase, userId: string): boolean {
  return showcase.choreographers.some((person) => person.userId === userId);
}

/** 枠の練習を足す・直す・消せるか。コレオは本番の日まで */
export function canEditShowcasePractice(
  viewer: ShowcaseViewer,
  showcase: Showcase,
  today: DateString,
): boolean {
  if (isGenreLead(viewer, showcase.genreId)) return true;
  return (
    viewer.role !== null &&
    isActiveMember(viewer.role) &&
    showcase.performanceDate >= today &&
    isChoreographer(showcase, viewer.userId)
  );
}

/**
 * ジャンル練のタブに並べるジャンル。自分のジャンルのあとに、部門長かコレオとして
 * 関わっているほかのジャンルを足す。`member` が false のジャンルでは、枠に入れない練習は足せない
 */
export function studioGenres(
  ownGenreIds: readonly number[],
  viewer: ShowcaseViewer,
  showcases: readonly Showcase[],
): { id: number; member: boolean }[] {
  const others = new Set<number>(viewer.leadGenreIds);
  for (const showcase of showcases) {
    if (isChoreographer(showcase, viewer.userId)) others.add(showcase.genreId);
  }
  return [
    ...ownGenreIds.map((id) => ({ id, member: true })),
    ...[...others]
      .filter((id) => !ownGenreIds.includes(id))
      .sort((a, b) => a - b)
      .map((id) => ({ id, member: false })),
  ];
}

/** 参加者にコレオを足す。ジャンルの人として入っていれば重ねない */
export function withChoreographers<T extends ShowcasePerson>(
  people: readonly T[],
  choreographers: readonly T[],
): T[] {
  const ids = new Set(people.map((person) => person.userId));
  return [...people, ...choreographers.filter((person) => !ids.has(person.userId))];
}

// ---------- 読み出し ----------

/**
 * `from` 以降に本番がある枠を、コレオと一緒に本番が近い順に読む。
 * 0045 を流していない DB では `null` (画面は枠の欄を出さない)
 */
export async function loadShowcases(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  from: DateString,
): Promise<{ showcases: Showcase[] | null; error: { code?: string; message: string } | null }> {
  const { data, error } = await supabase
    .from("showcases")
    .select(
      "id, genre_id, showcase_events!inner(kind, performance_date), showcase_choreographers(user_id, profiles(username))",
    )
    .eq("skipped", false)
    .gte("showcase_events.performance_date", from);
  if (isMissingRelation(error)) return { showcases: null, error: null };
  if (error) return { showcases: null, error };
  return {
    showcases: (
      (data ?? []) as {
        id: string;
        genre_id: number;
        showcase_events: { kind: ShowcaseEventKind; performance_date: DateString };
        showcase_choreographers:
          | { user_id: string; profiles: { username: string } | null }[]
          | null;
      }[]
    )
      .map((row) => ({
        id: row.id,
        genreId: row.genre_id,
        name: showcaseName(row.showcase_events.kind, row.genre_id),
        performanceDate: row.showcase_events.performance_date,
        choreographers: (row.showcase_choreographers ?? [])
          .map((c) => ({ userId: c.user_id, username: c.profiles?.username ?? "(不明)" }))
          .sort((a, b) => a.username.localeCompare(b.username, "ja")),
      }))
      .sort((a, b) => a.performanceDate.localeCompare(b.performanceDate)),
    error: null,
  };
}

/** 全ジャンルの部門長。0045 を流していない DB では `null` */
export async function loadGenreLeads(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
): Promise<GenreLead[] | null> {
  const { data, error } = await supabase
    .from("genre_leads")
    .select("genre_id, user_id, profiles(username)")
    .order("created_at");
  if (error) {
    // 部門長が読めなくても、練習の一覧は出し続ける (ボタンが出ないだけ)
    if (!isMissingRelation(error)) console.error("[showcases] 部門長を読めませんでした", error);
    return null;
  }
  return (
    (data ?? []) as {
      genre_id: number;
      user_id: string;
      profiles: { username: string } | null;
    }[]
  ).map((row) => ({
    genreId: row.genre_id,
    userId: row.user_id,
    username: row.profiles?.username ?? "(不明)",
  }));
}

/** 1つの枠のコレオ (現役だけ)。出欠の参加者に足す。枠が無い・表が無いなら空 */
export async function loadShowcaseChoreographers(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  showcaseId: string | null | undefined,
): Promise<{ people: ShowcasePerson[]; error: { code?: string; message: string } | null }> {
  if (!showcaseId) return { people: [], error: null };
  const { data, error } = await supabase
    .from("showcase_choreographers")
    .select("user_id, profiles!inner(username, role)")
    .eq("showcase_id", showcaseId)
    .not("profiles.role", "in", OFF_ROSTER_ROLES);
  if (isMissingRelation(error)) return { people: [], error: null };
  if (error) return { people: [], error };
  return {
    people: (
      (data ?? []) as { user_id: string; profiles: { username: string } }[]
    ).map((row) => ({ userId: row.user_id, username: row.profiles.username })),
    error: null,
  };
}
