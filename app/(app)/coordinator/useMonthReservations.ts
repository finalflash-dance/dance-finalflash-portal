"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { SlotInfo } from "@/lib/slots";
import { createClient } from "@/lib/supabase/client";
import { endOfMonth, normalizeTime, startOfMonth } from "@/lib/time";
import type { DateString } from "@/lib/types";

/**
 * 月ぶんの予約枠とコマを読む (SPEC.md §6.2 Step2 / §13.1)
 *
 * Step2 (コマ割り) と Step3 (公開) が同じ形のデータを見るので共有する。
 * **埋め込みで1クエリにまとめる** (§13.1「1画面あたりのDBクエリは埋め込みで
 * まとめ、N+1にしない」)。
 *
 * 読み出しは RLS 任せ (all_resv / sel_slots_pub / sel_claims がいずれも
 * coordinator 以上を許可している)。service role は使わない。
 */

export interface ReservationInfo {
  id: string;
  date: DateString;
  startTime: string;
  endTime: string;
  roomId: number;
  slots: SlotInfo[];
}

interface RawClaim {
  id: string;
  start_time: string;
  end_time: string;
  profiles: { username: string } | null;
}

interface RawSlot {
  id: string;
  start_time: string;
  end_time: string;
  status: SlotInfo["status"];
  genre_id: number | null;
  target_generations: number[] | null;
  published: boolean;
  claims: RawClaim[] | null;
}

interface RawReservation {
  id: string;
  date: DateString;
  start_time: string;
  end_time: string;
  room_id: number;
  slots: RawSlot[] | null;
}

export function useMonthReservations(month: DateString) {
  const [reservations, setReservations] = useState<ReservationInfo[]>([]);
  const [generations, setGenerations] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 月を続けて変えると、前の月の返事があとから届くことがある。最後に頼んだものだけ使う (v1.85)
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    setError(null);
    const supabase = createClient();

    const [resvResult, profileResult] = await Promise.all([
      supabase
        .from("reservations")
        .select(
          "id, date, start_time, end_time, room_id, slots(id, start_time, end_time, status, genre_id, target_generations, published, claims(id, start_time, end_time, profiles(username)))",
        )
        .eq("status", "active")
        .gte("date", startOfMonth(month))
        .lte("date", endOfMonth(month))
        .order("date"),
      // 対象期のチェックボックスに出す候補。OB も含めて実在する期だけを出す。
      // **閲覧のみ (v1.30) は外す** — 引退した代が見るためだけに残っていると、
      // 誰も練習しない期が候補に並ぶ
      supabase.from("profiles").select("generation").neq("role", "viewer"),
    ]);
    if (ticket !== latest.current) return;

    setLoading(false);

    if (resvResult.error) {
      setError(`予約枠を取得できませんでした: ${resvResult.error.message}`);
      return;
    }
    if (profileResult.error) {
      setError(`期の一覧を取得できませんでした: ${profileResult.error.message}`);
      return;
    }

    setReservations(
      ((resvResult.data ?? []) as unknown as RawReservation[]).map((row) => ({
        id: row.id,
        date: row.date,
        startTime: normalizeTime(row.start_time),
        endTime: normalizeTime(row.end_time),
        roomId: row.room_id,
        slots: (row.slots ?? []).map((slot) => ({
          id: slot.id,
          startTime: normalizeTime(slot.start_time),
          endTime: normalizeTime(slot.end_time),
          status: slot.status,
          genreId: slot.genre_id,
          targetGenerations: slot.target_generations,
          published: slot.published,
          claims: (slot.claims ?? []).map((claim) => ({
            id: claim.id,
            username: claim.profiles?.username ?? "(不明)",
            startTime: normalizeTime(claim.start_time),
            endTime: normalizeTime(claim.end_time),
          })),
        })),
      })),
    );

    setGenerations(
      [
        ...new Set(
          ((profileResult.data ?? []) as { generation: number }[]).map(
            (p) => p.generation,
          ),
        ),
      ].sort((a, b) => b - a),
    );
  }, [month]);

  useEffect(() => {
    // **月が変わったときだけ**前の月の内容を捨てる。
    // reload() は中身を残したまま読み直すので、コマを保存しても
    // 画面が「読み込み中」に切り替わらず、スクロール位置が保たれる
    setReservations([]);
    load();
  }, [load]);

  /**
   * 表から1セル書き換えたときに、手元の状態だけ差し替える (v1.28)。
   *
   * **月ぶんを読み直さない。** コマ割り表は1か月ぶんを数十回叩いて埋めるので、
   * 1クリックごとに再読込すると毎回待たされる。保存の成否は書き込みの
   * 戻り値で分かっているので、読み直す必要があるのは失敗したときだけ。
   */
  const applySlot = useCallback(
    (reservationId: string, slot: SlotInfo) => {
      setReservations((current) =>
        current.map((reservation) =>
          reservation.id !== reservationId
            ? reservation
            : {
                ...reservation,
                slots: reservation.slots.some((s) => s.id === slot.id)
                  ? reservation.slots.map((s) => (s.id === slot.id ? slot : s))
                  : [...reservation.slots, slot],
              },
        ),
      );
    },
    [],
  );

  const dropSlot = useCallback((slotId: string) => {
    setReservations((current) =>
      current.map((reservation) => ({
        ...reservation,
        slots: reservation.slots.filter((slot) => slot.id !== slotId),
      })),
    );
  }, []);

  return {
    reservations,
    generations,
    loading,
    error,
    reload: load,
    setError,
    applySlot,
    dropSlot,
  };
}
