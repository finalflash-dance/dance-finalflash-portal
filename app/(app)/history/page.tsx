import { notFound, redirect } from "next/navigation";

import { getCurrentProfile } from "@/lib/auth/session";
import { hasSupabaseEnv } from "@/lib/env";
import { historyFilters, type FacilityHistory } from "@/lib/facility-history";
import { fetchRooms } from "@/lib/rooms-server";
import { isMissingRelation } from "@/lib/schema-errors";
import { createClient } from "@/lib/supabase/server";
import { todayInTokyo } from "@/lib/time";

import { HistoryClient } from "./HistoryClient";

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!hasSupabaseEnv()) redirect("/demo/history");
  const profile = await getCurrentProfile();
  if (!profile || profile.role === "ob") notFound();

  const today = todayInTokyo();
  const filters = historyFilters(await searchParams, today);
  const supabase = await createClient();
  const [{ data, error }, rooms] = await Promise.all([
    supabase.rpc("get_facility_usage_history", {
      p_from: filters.from, p_to: filters.to, p_section: filters.section || null,
      p_room_id: filters.room, p_kind: filters.kind || null, p_group: filters.group || null,
    }),
    fetchRooms(supabase),
  ]);

  return (
    <HistoryClient
      key={JSON.stringify(filters)}
      today={today}
      filters={filters}
      rooms={rooms}
      data={(data as FacilityHistory | null) ?? { entries: [], rooms: [] }}
      error={error ? (isMissingRelation(error) ? "現在、施設利用履歴を利用できません。" : "施設利用履歴を取得できませんでした。") : null}
    />
  );
}
