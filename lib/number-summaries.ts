import "server-only";

import type { NumberSummary } from "@/components/NumberList";
import { isMissingRelation } from "@/lib/schema-errors";
import type { createClient } from "@/lib/supabase/server";
import { normalizeTime } from "@/lib/time";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * ナンバーの一覧に出す要約 (SPEC.md §6.3 / §7 / v1.68)。
 *
 * ナンバータブ (参加中だけ) と運営の「進行中のナンバー」(3役、全件) の両方で使う。
 * どの行が返るかは RLS が決める (3役は全件 / 0033)。
 * 本番の日 (0038) や主催名が読めない DB では列を外して読み直す。
 */
export async function loadNumberSummaries(
  supabase: ServerClient,
  userId: string,
  today: string,
): Promise<{ numbers: NumberSummary[]; error: string | null }> {
  async function loadNumbers() {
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

  const [numbersResult, numberClaimsResult] = await Promise.all([
    loadNumbers(),
    supabase
      .from("claims")
      .select("id, number_id, start_time, end_time, slots!inner(date, published)")
      .eq("usage_type", "number")
      .eq("slots.published", true)
      .gte("slots.date", today),
  ]);

  // 空き申請側の取得失敗でもナンバー一覧自体は表示を続ける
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
      isOwner: row.owner_id === userId,
      isMember: members.some((m) => m.user_id === userId),
      ownerName: row.owner?.username ?? null,
      memberCount: members.length,
      nextEvent: upcoming[0] ?? null,
      performanceDate: row.performance_date ?? null,
    };
  });

  return { numbers, error: numbersResult.error?.message ?? null };
}
