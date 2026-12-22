"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  DEFAULT_PERIODS,
  overrideKey,
  periodsFor,
  periodsKey,
  renumber,
  type PeriodTable,
  type SlotPeriod,
} from "@/lib/slot-grid";
import { createClient } from "@/lib/supabase/client";
import { endOfMonth, normalizeTime, startOfMonth } from "@/lib/time";
import type { DateString } from "@/lib/types";

/**
 * その月のコマの時間を読み書きする (SPEC.md §6.2 Step2 / v1.28, v1.29)
 *
 * 2段構え:
 *   **基準** … その月の区切り。折衝がまずこれを入れる。下書きで持ち、保存で確定
 *   **上書き** … 日にち×所在ごとの例外。表のセルを直すと**その場で保存**する
 *
 * 基準だけ下書きにしてあるのは、打っている途中の値が他の折衝係に
 * 見えてしまうのを避けるため。上書きは1か所を直す操作なので、
 * 押した時点で確定させたほうが手数が少ない。
 *
 * 保存されていない月は**前に保存した月の基準を下書きとして返す** (v1.85。無ければ既定の4コマ)。
 * 空の表を出して「まず時間を入れてください」と言うより、
 * いつもの時間で ○ が付いた表をいきなり見せたほうが早い。
 */

interface RawBase {
  position: number;
  start_time: string;
  end_time: string;
}

interface RawOverride extends RawBase {
  date: DateString;
  section: string;
}

function toPeriods(rows: RawBase[]): SlotPeriod[] {
  return rows
    .map((row) => ({
      position: row.position,
      startTime: normalizeTime(row.start_time),
      endTime: normalizeTime(row.end_time),
    }))
    .sort((a, b) => a.position - b.position);
}

/** 一番近い前の月に保存した基準。毎月ほぼ同じなので、決めていない月の下書きに使う */
async function loadPreviousBase(
  supabase: ReturnType<typeof createClient>,
  month: DateString,
): Promise<SlotPeriod[] | null> {
  // コマは1か月に12個まで (0017) なので、12行あれば直前の月は必ず揃う
  const { data } = await supabase
    .from("slot_period_base")
    .select("month, position, start_time, end_time")
    .lt("month", month)
    .order("month", { ascending: false })
    .order("position")
    .limit(12);
  const rows = (data ?? []) as (RawBase & { month: string })[];
  if (rows.length === 0) return null;
  return toPeriods(rows.filter((row) => row.month === rows[0].month));
}

/** 同じ建物で、同じ数のコマを持つ日をまとめる */
function groupEntries(
  entries: readonly { date: DateString; section: string; periods: SlotPeriod[] }[],
): { section: string; count: number; dates: DateString[] }[] {
  const groups = new Map<string, { section: string; count: number; dates: DateString[] }>();
  for (const { date, section, periods } of entries) {
    const key = `${section}|${periods.length}`;
    const group = groups.get(key) ?? { section, count: periods.length, dates: [] };
    group.dates.push(date);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** 上書きが基準と同じ内容になったら、行を残さず消す (表を汚さない) */
function sameAsBase(periods: SlotPeriod[], base: SlotPeriod[]): boolean {
  return periodsKey(periods) === periodsKey(base);
}

export function useSlotPeriods(month: DateString) {
  const [table, setTable] = useState<PeriodTable>({
    base: [...DEFAULT_PERIODS],
    overrides: new Map(),
  });
  /** その月のコマの時間が保存されているか。まだなら table.base は下書き */
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 月を続けて変えると、前の月の返事があとから届くことがある。最後に頼んだものだけ使う
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    const supabase = createClient();
    const [baseResult, overrideResult] = await Promise.all([
      supabase
        .from("slot_period_base")
        .select("position, start_time, end_time")
        .eq("month", month),
      supabase
        .from("slot_period_overrides")
        .select("date, section, position, start_time, end_time")
        .gte("date", startOfMonth(month))
        .lte("date", endOfMonth(month)),
    ]);
    if (ticket !== latest.current) return;

    if (baseResult.error || overrideResult.error) {
      setError(
        `コマの時間を取得できませんでした: ${
          (baseResult.error ?? overrideResult.error)?.message
        }`,
      );
      setLoading(false);
      return;
    }
    setError(null);

    const baseRows = (baseResult.data ?? []) as RawBase[];
    let base = toPeriods(baseRows);
    if (baseRows.length === 0) {
      const previous = await loadPreviousBase(supabase, month);
      if (ticket !== latest.current) return;
      base = previous ?? [...DEFAULT_PERIODS];
    }

    const overrides = new Map<string, SlotPeriod[]>();
    const rows = (overrideResult.data ?? []) as RawOverride[];
    for (const key of new Set(rows.map((r) => overrideKey(r.date, r.section)))) {
      overrides.set(
        key,
        toPeriods(
          rows.filter((r) => overrideKey(r.date, r.section) === key),
        ),
      );
    }

    setSaved(baseRows.length > 0);
    setTable({ base, overrides });
    setLoading(false);
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * 月の基準を保存する。
   *
   * **upsert が先、余りの削除が後。** 逆にすると、途中で失敗したときに
   * コマの時間が1つも無い月になり、表から ○ が全部消える。
   */
  const saveBase = useCallback(
    async (periods: SlotPeriod[]): Promise<boolean> => {
      const supabase = createClient();
      const rows = renumber(periods).map((period) => ({
        month,
        position: period.position,
        start_time: period.startTime,
        end_time: period.endTime,
      }));

      if (rows.length > 0) {
        const { error: upsertError } = await supabase
          .from("slot_period_base")
          .upsert(rows, { onConflict: "month,position" });
        if (upsertError) {
          setError(`コマの時間を保存できませんでした: ${upsertError.message}`);
          return false;
        }
      }
      const { error: deleteError } = await supabase
        .from("slot_period_base")
        .delete()
        .eq("month", month)
        .gt("position", rows.length);
      if (deleteError) {
        setError(`古いコマを消せませんでした: ${deleteError.message}`);
        return false;
      }

      setError(null);
      await load();
      return true;
    },
    [month, load],
  );

  /**
   * 日にち×所在の上書きをまとめて保存する。
   *
   * 「この場所の全日に適用」「この日の全場所に適用」でも同じ道を通る。
   * 基準と同じ内容になったものは**行を作らず消す** — 上書きが残っていると、
   * あとで基準を直したときにそこだけ古い時間のままになる。
   */
  const saveOverrides = useCallback(
    async (
      entries: { date: DateString; section: string; periods: SlotPeriod[] }[],
      base: SlotPeriod[],
    ): Promise<boolean> => {
      const supabase = createClient();
      const toWrite = entries.filter((e) => !sameAsBase(e.periods, base));
      const toDelete = entries.filter((e) => sameAsBase(e.periods, base));

      const rows = toWrite.flatMap((entry) =>
        renumber(entry.periods).map((period) => ({
          date: entry.date,
          section: entry.section,
          position: period.position,
          start_time: period.startTime,
          end_time: period.endTime,
        })),
      );

      if (rows.length > 0) {
        const { error: upsertError } = await supabase
          .from("slot_period_overrides")
          .upsert(rows, { onConflict: "date,section,position" });
        if (upsertError) {
          setError(`コマの時間を保存できませんでした: ${upsertError.message}`);
          return false;
        }
      }

      // 余ったコマ (減らしたぶん) と、基準に戻したぶんを消す
      // 建物の月ぶんをまとめて直すと数十日になるので、同じ建物・同じ数はまとめて1回で消す (v1.85)
      for (const group of groupEntries(toWrite)) {
        const { error: trimError } = await supabase
          .from("slot_period_overrides")
          .delete()
          .in("date", group.dates)
          .eq("section", group.section)
          .gt("position", group.count);
        if (trimError) {
          setError(`古いコマを消せませんでした: ${trimError.message}`);
          return false;
        }
      }
      for (const group of groupEntries(toDelete)) {
        const { error: dropError } = await supabase
          .from("slot_period_overrides")
          .delete()
          .in("date", group.dates)
          .eq("section", group.section);
        if (dropError) {
          setError(`上書きを消せませんでした: ${dropError.message}`);
          return false;
        }
      }

      setError(null);
      await load();
      return true;
    },
    [load],
  );

  /** その日の全所在でコマを1つ増やす / 減らす */
  const changeRowCount = useCallback(
    async (
      date: DateString,
      sections: readonly string[],
      next: (periods: SlotPeriod[]) => SlotPeriod[],
    ): Promise<boolean> => {
      const entries = sections.map((section) => ({
        date,
        section,
        periods: next(periodsFor(table, date, section)),
      }));
      return saveOverrides(entries, table.base);
    },
    [table, saveOverrides],
  );

  return {
    table,
    saved,
    loading,
    error,
    setError,
    saveBase,
    saveOverrides,
    changeRowCount,
    reload: load,
  };
}
