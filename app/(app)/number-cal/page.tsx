import { redirect } from "next/navigation";

import { SetupNotice } from "@/components/SetupNotice";
import type { StudioPractice } from "@/components/StudioPracticeSection";
import { getCurrentProfile } from "@/lib/auth/session";
import {
  GENRE_BY_ID,
  OFF_ROSTER_ROLES,
  isActiveMember,
} from "@/lib/constants";
import { hasSupabaseEnv } from "@/lib/env";
import { hasSchemaV2 } from "@/lib/schema";
import { isMissingRelation } from "@/lib/schema-errors";
import { createClient } from "@/lib/supabase/server";
import { normalizeTime, todayInTokyo } from "@/lib/time";

import { NumberCalendarClient } from "./NumberCalendarClient";

/**
 * タブ② ナンバー (SPEC.md §6.3 / §6.3.1 / v1.56)
 *
 * 所属ナンバーの一覧・新規作成と、自分のジャンル (1/2/3ジャン) のスタ練の設定。
 * 3役(`admin`)には参加外のナンバーも含めた全件を閲覧専用で返す(RLS `sel_numbers` / 0033)。
 */
export default async function NumberTabPage() {
  if (!hasSupabaseEnv()) {
    return <SetupNotice />;
  }

  const profile = await getCurrentProfile();
  if (!profile) {
    redirect("/login");
  }

  const today = todayInTokyo();
  const isOb = !isActiveMember(profile.role);
  const isAdmin = profile.role === "admin";
  const supabase = await createClient();

  const { data: subgenreRows } = isOb || !(await hasSchemaV2())
    ? { data: [] }
    : await supabase
        .from("user_subgenres")
        .select("slot, genre_id")
        .eq("user_id", profile.user_id)
        .order("slot");
  const studioGenreIds = isOb
    ? []
    : [
        profile.main_genre_id,
        ...((subgenreRows ?? []) as { genre_id: number }[]).map((row) => row.genre_id),
      ].filter((id, index, all) => all.indexOf(id) === index);

  async function loadNumbers() {
    // 本番の日 (0038) が無い DB では列を外して読み直す (SPEC.md §6.3 / v1.65)
    const withPerformance = await supabase
      .from("numbers")
      .select(
        "id, name, owner_id, performance_date, owner:profiles!numbers_owner_id_fkey(username), number_members(user_id), number_events(date, start_time)",
      )
      .order("created_at");
    if (!withPerformance.error || !isMissingRelation(withPerformance.error)) return withPerformance;
    const full = await supabase
      .from("numbers")
      .select(
        "id, name, owner_id, owner:profiles!numbers_owner_id_fkey(username), number_members(user_id), number_events(date, start_time)",
      )
      .order("created_at");
    if (!full.error || !isMissingRelation(full.error)) return full;
    return supabase
      .from("numbers")
      .select("id, name, owner_id, number_members(user_id), number_events(date, start_time)")
      .order("created_at");
  }

  const [numbersResult, practicesResult, genreClaimsResult, numberClaimsResult, generationsResult] =
    await Promise.all([
      loadNumbers(),
      isOb || studioGenreIds.length === 0
        ? Promise.resolve({ data: [], error: null })
        : supabase
            .from("genre_practices")
            .select(
              "id, genre_id, date, start_time, end_time, place, note, target_generations, created_by, profiles(username)",
            )
            .in("genre_id", studioGenreIds)
            .gte("date", today)
            .order("date"),
      isOb || studioGenreIds.length === 0
        ? Promise.resolve({ data: [], error: null })
        : supabase
            .from("claims")
            .select(
              "id, genre_id, user_id, start_time, end_time, purpose, profiles(username), slots!inner(date, published, rooms(name))",
            )
            .eq("usage_type", "genre")
            .in("genre_id", studioGenreIds)
            .eq("slots.published", true)
            .gte("slots.date", today),
      supabase
        .from("claims")
        .select("id, number_id, start_time, end_time, slots!inner(date, published)")
        .eq("usage_type", "number")
        .eq("slots.published", true)
        .gte("slots.date", today),
      isOb
        ? Promise.resolve({ data: [], error: null })
        : supabase
            .from("profiles")
            .select("generation")
            .not("role", "in", OFF_ROSTER_ROLES),
    ]);

  const generations = [
    ...new Set(
      ((generationsResult.data ?? []) as { generation: number }[]).map(
        (row) => row.generation,
      ),
    ),
  ].sort((a, b) => b - a);

  const claimDatesByNumber = new Map<string, { date: string; startTime: string }[]>();
  if (!numberClaimsResult.error) {
    for (const row of (numberClaimsResult.data ?? []) as unknown as {
      number_id: string | null;
      start_time: string;
      slots: { date: string } | null;
    }[]) {
      if (!row.number_id || !row.slots) continue;
      const list = claimDatesByNumber.get(row.number_id) ?? [];
      list.push({ date: row.slots.date, startTime: normalizeTime(row.start_time) });
      claimDatesByNumber.set(row.number_id, list);
    }
  } else if (!isMissingRelation(numberClaimsResult.error)) {
    // 空き申請側の取得失敗でもナンバー一覧自体は表示を続ける
  }

  const numbers = (
    (numbersResult.data ?? []) as unknown as {
      id: string;
      name: string;
      owner_id: string;
      performance_date?: string | null;
      owner?: { username: string } | null;
      number_members: { user_id: string }[] | null;
      number_events?: { date: string; start_time: string }[] | null;
    }[]
  ).map((row) => {
    const members = row.number_members ?? [];
    const upcoming = [
      ...(row.number_events ?? [])
        .filter((e) => e.date >= today)
        .map((e) => ({ date: e.date, startTime: normalizeTime(e.start_time) })),
      ...(claimDatesByNumber.get(row.id) ?? []),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
    return {
      id: row.id,
      name: row.name,
      isOwner: row.owner_id === profile.user_id,
      isMember: members.some((m) => m.user_id === profile.user_id),
      ownerName: row.owner?.username ?? null,
      memberCount: members.length,
      nextEvent: upcoming[0] ?? null,
      performanceDate: row.performance_date ?? null,
    };
  });

  const practiceRows: { genreId: number; practice: StudioPractice }[] = [
    ...(
      (practicesResult.data ?? []) as unknown as {
        id: string;
        genre_id: number;
        date: string;
        start_time: string;
        end_time: string;
        place: string;
        note: string | null;
        target_generations: number[] | null;
        created_by: string;
        profiles: { username: string } | null;
      }[]
    ).map((row) => ({
      genreId: row.genre_id,
      practice: {
        id: row.id,
        date: row.date,
        startTime: normalizeTime(row.start_time),
        endTime: normalizeTime(row.end_time),
        place: row.place,
        note: row.note,
        targetGenerations: row.target_generations,
        createdBy: row.created_by,
        createdByName: row.profiles?.username ?? "(不明)",
        source: "studio" as const,
      },
    })),
    ...(!genreClaimsResult.error
      ? (
          (genreClaimsResult.data ?? []) as unknown as {
            id: string;
            genre_id: number | null;
            user_id: string;
            start_time: string;
            end_time: string;
            purpose: string | null;
            profiles: { username: string } | null;
            slots: { date: string; rooms: { name: string } | null } | null;
          }[]
        )
          .filter((row) => row.genre_id !== null && row.slots !== null)
          .map((row) => ({
            genreId: row.genre_id!,
            practice: {
              id: row.id,
              date: row.slots!.date,
              startTime: normalizeTime(row.start_time),
              endTime: normalizeTime(row.end_time),
              place: row.slots!.rooms?.name ?? "",
              note: row.purpose,
              targetGenerations: null,
              createdBy: row.user_id,
              createdByName: row.profiles?.username ?? "(不明)",
              source: "claim" as const,
            },
          }))
      : []),
  ];

  const genreClaimsError =
    genreClaimsResult.error && !isMissingRelation(genreClaimsResult.error)
      ? genreClaimsResult.error
      : null;
  const loadError = practicesResult.error ?? genreClaimsError;

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-3">
      <h1 className="sr-only">ナンバー</h1>

      {loadError ? (
        <p
          role="alert"
          className="rounded-lg bg-[var(--danger-bg)] px-3 py-2 text-[15px] text-[var(--danger-fg)]"
        >
          スタ練の取得に失敗しました: {loadError.message}
        </p>
      ) : null}

      <NumberCalendarClient
        currentUserId={profile.user_id}
        numbers={numbers}
        numbersError={numbersResult.error?.message ?? null}
        studioGenres={studioGenreIds.map((id) => ({
          id,
          code: GENRE_BY_ID.get(id)?.code ?? "?",
          practices: practiceRows
            .filter((row) => row.genreId === id)
            .map((row) => row.practice)
            .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)),
        }))}
        generations={generations}
        isAdmin={isAdmin}
      />
    </main>
  );
}
