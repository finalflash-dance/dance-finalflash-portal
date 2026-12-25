import { notFound, redirect } from "next/navigation";

import { SetupNotice } from "@/components/SetupNotice";
import { getCurrentProfile } from "@/lib/auth/session";
import { hasSupabaseEnv } from "@/lib/env";
import { readNumberInvite } from "@/lib/number-invites";
import { isMissingRelation } from "@/lib/schema-errors";
import { createClient } from "@/lib/supabase/server";
import { normalizeTime } from "@/lib/time";

import { NumberDetailClient } from "./NumberDetailClient";

/**
 * ナンバー詳細: 日程一覧 + メンバー管理 (SPEC.md §6.3 / §7)
 *
 * **非メンバー(3役・admin を除く)は 404。** ここでは権限を判定しておらず、RLS の `sel_numbers`
 * (= is_number_member or admin) が閲覧権のない人に 0 件を返すので、
 * 「取れなかった = 見せてはいけない」として notFound() に落としている。
 * 存在の有無すら漏らさないための形 (SPEC §7)。
 *
 * このページは (calendar) グループの外にあるので loading 境界より上にあり、
 * notFound() が本当に HTTP 404 を返す。
 */
export default async function NumberDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!hasSupabaseEnv()) {
    return <SetupNotice />;
  }

  const profile = await getCurrentProfile();
  if (!profile) {
    redirect("/login");
  }

  const { id } = await params;
  const supabase = await createClient();
  // 本番の日 (0038) が無い DB では列を外して読み直す (SPEC.md §6.3 / v1.65)
  const columns =
    "id, name, owner_id, number_members(user_id, profiles(username, generation, main_genre_id, role)), number_events(id, date, start_time, end_time, place, note)";
  async function loadNumber() {
    const withPerformance = await supabase
      .from("numbers")
      .select(`${columns}, performance_date`)
      .eq("id", id)
      .maybeSingle();
    if (!withPerformance.error || !isMissingRelation(withPerformance.error)) return withPerformance;
    return supabase.from("numbers").select(columns).eq("id", id).maybeSingle();
  }
  const [{ data }, claimsRes] = await Promise.all([
    loadNumber(),
    supabase
      .from("claims")
      .select(
        "id, user_id, start_time, end_time, purpose, profiles(username), slots!inner(date, published, rooms(name))",
      )
      .eq("usage_type", "number")
      .eq("number_id", id)
      .eq("slots.published", true),
  ]);

  if (!data) {
    notFound();
  }

  const row = data as unknown as {
    id: string;
    name: string;
    owner_id: string;
    performance_date?: string | null;
    number_members: {
      user_id: string;
      profiles: {
        username: string;
        generation: number;
        main_genre_id: number;
        role: string;
      } | null;
    }[] | null;
    number_events: {
      id: string;
      date: string;
      start_time: string;
      end_time: string;
      place: string;
      note: string | null;
    }[] | null;
  };

  const claimRows =
    claimsRes.error && isMissingRelation(claimsRes.error)
      ? []
      : ((claimsRes.data ?? []) as unknown as {
          id: string;
          user_id: string;
          start_time: string;
          end_time: string;
          purpose: string | null;
          profiles: { username: string } | null;
          slots: { date: string; rooms: { name: string } | null } | null;
        }[]);

  const events = [
    ...(row.number_events ?? []).map((event) => ({
      id: event.id,
      date: event.date,
      startTime: normalizeTime(event.start_time),
      endTime: normalizeTime(event.end_time),
      place: event.place,
      note: event.note,
      source: "event" as const,
    })),
    ...claimRows
      .filter((claim) => claim.slots !== null)
      .map((claim) => ({
        id: claim.id,
        date: claim.slots!.date,
        startTime: normalizeTime(claim.start_time),
        endTime: normalizeTime(claim.end_time),
        place: claim.slots!.rooms?.name ?? "",
        note: claim.purpose,
        source: "claim" as const,
        claimOwnerId: claim.user_id,
        claimOwnerName: claim.profiles?.username ?? null,
      })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));

  // 招待リンク (0044)。service role で読むので、**主催のときだけ読む**
  const invite =
    row.owner_id === profile.user_id ? await readNumberInvite(id).catch(() => undefined) : undefined;

  return (
    <NumberDetailClient
      number={{
        id: row.id,
        name: row.name,
        ownerId: row.owner_id,
        performanceDate: "performance_date" in row ? (row.performance_date ?? null) : undefined,
      }}
      members={(row.number_members ?? []).map((member) => ({
        userId: member.user_id,
        username: member.profiles?.username ?? "(不明)",
        generation: member.profiles?.generation ?? 0,
        mainGenreId: member.profiles?.main_genre_id ?? 0,
        isOb: member.profiles?.role === "ob",
      }))}
      events={events}
      currentUserId={profile.user_id}
      isAdmin={profile.role === "admin"}
      initialInvite={invite}
    />
  );
}
