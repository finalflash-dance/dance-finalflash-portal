"use client";

import { useState } from "react";

import { CenterCard } from "@/components/CenterCard";
import { CloseGlyph } from "@/components/Glyphs";
import {
  GroupHeader,
  actionButtonClass,
  compactInputClass,
  groupClass,
  quietButtonClass,
} from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import {
  nextPeriod,
  periodsKey,
  renumber,
  timesBySection,
  validatePeriods,
  type SlotPeriod,
} from "@/lib/slot-grid";
import {
  daysInMonth,
  finalizeTimeInput,
  formatDate,
  formatTimeRange,
  normalizeTimeInput,
  parseDate,
} from "@/lib/time";
import type { DateString } from "@/lib/types";

import type { useSlotPeriods } from "./useSlotPeriods";

/**
 * コマの時間 (SPEC.md §6.2 Step2-2 / v1.85)
 *
 * 予約枠は「09:00〜21:30」のように長いので、何時から何時を1コマにするかを
 * 建物ごとに決める。日程調整で聞く時間も、割り振りの表の行も、ここで決まる。
 * 日によって違うときだけ、割り振りの「表」で時間の列を押して直す。
 */
export function SlotTimes({
  month,
  days,
  periods,
  answered,
  disabled = false,
  onSaved,
}: {
  month: DateString;
  /** 予約のある日と建物 */
  days: readonly { date: DateString; section: string }[];
  periods: ReturnType<typeof useSlotPeriods>;
  /** もう希望を答えた人がいる。時間を変えるとその回答が使えなくなる */
  answered: boolean;
  disabled?: boolean;
  onSaved: () => void;
}) {
  const { table, saved } = periods;
  /** まだ保存していない月で、建物ごとに直した時間 */
  const [drafts, setDrafts] = useState<Record<string, SlotPeriod[]>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const groups = timesBySection(table, days).map((group) =>
    !saved && drafts[group.section] ? { ...group, periods: drafts[group.section] } : group,
  );
  if (groups.length === 0) return null;
  const busy = disabled || pending || periods.loading;

  /** その建物の、例外の日を除いた月の全部の日。あとから予約が増えても同じ時間になるように */
  function entriesFor(section: string, next: SlotPeriod[], exceptions: readonly DateString[]) {
    const { year, month: monthNumber } = parseDate(month);
    return Array.from({ length: daysInMonth(year, monthNumber) }, (_, i) => formatDate(year, monthNumber, i + 1))
      .filter((date) => !exceptions.includes(date))
      .map((date) => ({ date, section, periods: next }));
  }

  async function saveAll() {
    setPending(true);
    const base = groups[0].periods;
    // 基準を後に保存する。先だと、読み直した一瞬だけほかの建物も同じ時間に見える
    let ok = await periods.saveOverrides(
      groups.slice(1).flatMap((group) => entriesFor(group.section, group.periods, group.exceptions)),
      base,
    );
    if (ok) ok = await periods.saveBase(base);
    setPending(false);
    if (!ok) return;
    setDrafts({});
    onSaved();
  }

  async function saveSection(section: string, next: SlotPeriod[]) {
    setEditing(null);
    const group = groups.find((g) => g.section === section);
    if (!group || periodsKey(group.periods) === periodsKey(next)) return;
    if (!saved) {
      setDrafts((prev) => ({ ...prev, [section]: next }));
      return;
    }
    if (
      answered &&
      !(await confirmAction({
        message: `${section}のコマの時間を変えると、変えたコマにもらった希望は使えなくなります。`,
        confirmLabel: "時間を変える",
        destructive: true,
      }))
    ) {
      return;
    }
    setPending(true);
    const ok = await periods.saveOverrides(entriesFor(section, next, group.exceptions), table.base);
    setPending(false);
    if (ok) onSaved();
  }

  const current = groups.find((group) => group.section === editing);

  return (
    <section aria-labelledby="slot-times-title">
      <GroupHeader>
        <span id="slot-times-title">コマの時間</span>
      </GroupHeader>
      <ul className={groupClass}>
        {groups.map((group) => (
          <li key={group.section}>
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(group.section)}
              className="flex min-h-[56px] w-full items-center gap-4 px-4 py-2.5 text-left active:bg-[var(--fill)]"
            >
              <span className="w-24 shrink-0 text-[17px]">{group.section}</span>
              <span className="min-w-0 flex-1 text-[15px] tabular-nums text-[var(--muted)]">
                {group.periods.map((p) => formatTimeRange(p.startTime, p.endTime)).join("・")}
                {group.exceptions.length > 0 ? (
                  <span className="block text-[13px]">ほか{group.exceptions.length}日は別の時間</span>
                ) : null}
              </span>
              <svg viewBox="0 0 8 14" width="7" height="12" aria-hidden className="shrink-0 text-[var(--muted)] opacity-60">
                <path d="M1.5 1.5L6.5 7l-5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
      {saved ? null : (
        <div className="mt-4 flex justify-center">
          <button type="button" disabled={busy} onClick={() => void saveAll()} className={actionButtonClass}>
            {pending ? "保存しています…" : "この時間で決める"}
          </button>
        </div>
      )}

      {current ? (
        <TimesDialog
          section={current.section}
          initial={current.periods}
          onSave={(next) => void saveSection(current.section, next)}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}

function TimesDialog({
  section,
  initial,
  onSave,
  onClose,
}: {
  section: string;
  initial: SlotPeriod[];
  onSave: (periods: SlotPeriod[]) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const invalid = draft.length === 0 ? "コマを1つ以上入れてください" : validatePeriods(draft);

  function update(index: number, patch: Partial<SlotPeriod>) {
    setDraft((prev) => prev.map((period, i) => (i === index ? { ...period, ...patch } : period)));
  }

  return (
    <CenterCard title={`${section}のコマの時間`} label={`${section}のコマの時間`} onClose={onClose}>
      <ol className="mt-4 space-y-2">
        {draft.map((period, index) => (
          <li key={index} className="flex items-center gap-2">
            <span className="w-5 text-[13px] text-[var(--muted)] tabular-nums">{index + 1}</span>
            {(["startTime", "endTime"] as const).map((field, n) => (
              <span key={field} className="contents">
                {n === 1 ? <span className="text-[15px] text-[var(--muted)]">〜</span> : null}
                <input
                  aria-label={`${index + 1}コマ目の${n === 0 ? "開始" : "終了"}時刻`}
                  value={period[field]}
                  placeholder={n === 0 ? "1800" : "1930"}
                  inputMode="numeric"
                  onChange={(e) => update(index, { [field]: normalizeTimeInput(e.target.value) })}
                  onBlur={(e) => update(index, { [field]: finalizeTimeInput(e.target.value) })}
                  className={`${compactInputClass} h-11 w-[5.5rem] text-center tabular-nums`}
                />
              </span>
            ))}
            <button
              type="button"
              aria-label={`${index + 1}コマ目を消す`}
              onClick={() => setDraft((prev) => renumber(prev.filter((_, i) => i !== index)))}
              className="grid h-11 w-11 place-items-center rounded-full text-[var(--muted)]"
            >
              <CloseGlyph size={14} />
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        disabled={draft.length >= 12}
        onClick={() => setDraft((prev) => [...prev, nextPeriod(prev)])}
        className={`${quietButtonClass} -ml-2 mt-1`}
      >
        コマを足す
      </button>
      {invalid ? (
        <p role="alert" className="text-[13px] text-[var(--danger-fg)]">
          {invalid}
        </p>
      ) : null}
      <div className="mt-4 flex justify-center">
        <button type="button" disabled={invalid !== null} onClick={() => onSave(renumber(draft))} className={actionButtonClass}>
          決定
        </button>
      </div>
    </CenterCard>
  );
}
