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
import { loadNumberSummaries } from "@/lib/number-summaries";
import { normalizeTime, todayInTokyo } from "@/lib/time";

import { NumberCalendarClient } from "./NumberCalendarClient";

/**
 * タブ② ナンバー (SPEC.md §6.3 / §6.3.1 / v1.56)
 *
 * 所属ナンバーの一覧・新規作成と、自分のジャンル (1/2/3ジャン) のスタ練の設定。
 * 一覧は参加中のナンバーだけ。3役の全件は運営の「進行中のナンバー」(/staff/numbers。v1.68)。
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

  const [numbersResult, practicesResult, genreClaimsResult, generationsResult] =
    await Promise.all([
      loadNumberSummaries(supabase, profile.user_id, today),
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

  // ナンバータブは参加中だけ (v1.68)。3役の全件は運営の「進行中のナンバー」で見る
  const numbers = numbersResult.numbers.filter((n) => n.isMember);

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
        numbersError={numbersResult.error}
        studioGenres={studioGenreIds.map((id) => ({
          id,
          code: GENRE_BY_ID.get(id)?.code ?? "?",
          practices: practiceRows
            .filter((row) => row.genreId === id)
            .map((row) => row.practice)
            .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)),
        }))}
        generations={generations}
      />
    </main>
  );
}
