"use client";

import { useState } from "react";

import { GroupHeader, buttonClass } from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import type { ScheduleRound } from "@/lib/scheduling/round";
import { addMonths, formatDateLabel, parseDate } from "@/lib/time";
import { showToast } from "@/lib/toast";
import type { DateString } from "@/lib/types";

/**
 * 折衝の最初の画面 (SPEC.md §6.2 / v1.67。Figma D2「12月の練習」)
 *
 * 上に日程調整の回のカード (集まった人数・締切・次の一手)、その下に「流れ」
 * (予約を入れる → 割り振る → 公開する) の行。行を押すとその手順の画面を開く。
 */
export type OverviewTarget = "import" | "recruit" | "auto" | "review" | "publish";

export function CoordinatorOverview({
  month,
  onMonthChange,
  round,
  loading,
  accepting,
  showRound,
  demo,
  slotCount,
  genreSlots,
  drafts,
  reflected,
  onOpen,
  onRoundChanged,
}: {
  month: DateString;
  onMonthChange: (month: DateString) => void;
  round: ScheduleRound | null;
  loading: boolean;
  accepting: boolean;
  /** 日程調整の表がある DB か (0028 から) */
  showRound: boolean;
  demo: boolean;
  /** 入れた予約のコマの数 */
  slotCount: number;
  /** 割り振ったコマの数 */
  genreSlots: number;
  /** まだ公開していないコマの数 */
  drafts: number;
  reflected: boolean;
  onOpen: (target: OverviewTarget) => void;
  onRoundChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const monthNumber = parseDate(month).month;

  async function closeAndAllocate() {
    if (!round) return;
    if (
      !(await confirmAction({
        message: `${monthNumber}月の希望の受付を締め切って、割り振りに進みます。締め切ったあとは回答を変えられません。`,
        confirmLabel: "締め切る",
      }))
    ) {
      return;
    }
    if (!demo) {
      setBusy(true);
      const res = await fetch(`/api/schedule/rounds/${round.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "closed" }),
      }).catch(() => null);
      setBusy(false);
      if (!res?.ok) {
        const body = await res?.json().catch(() => null);
        showToast(body?.error ?? "締め切れませんでした。");
        return;
      }
      showToast("受付を締め切りました");
      await onRoundChanged();
    }
    onOpen("auto");
  }

  const allocateLocked = showRound && accepting;
  const rows: {
    target: OverviewTarget;
    label: string;
    sub: string;
    done: boolean;
    locked: boolean;
  }[] = [
    {
      target: "import",
      label: "予約を入れる",
      sub: slotCount ? `${slotCount}コマ` : "まだ入れていません",
      done: slotCount > 0,
      locked: false,
    },
    ...(showRound && !round
      ? [
          {
            target: "recruit" as const,
            label: "希望を集める",
            sub: "予約のコマを全員に聞きます",
            done: false,
            locked: slotCount === 0,
          },
        ]
      : []),
    {
      target: drafts || genreSlots ? "review" : "auto",
      label: "割り振る",
      sub: allocateLocked
        ? "締め切ったあと"
        : genreSlots
          ? drafts
            ? `${genreSlots}コマ・下書き${drafts}`
            : `${genreSlots}コマ`
          : "まだ割り振っていません",
      done: genreSlots > 0 && drafts === 0,
      locked: allocateLocked,
    },
    {
      target: "publish",
      label: "公開する",
      sub: reflected ? "公開しました" : "全員の予定に入ります",
      done: reflected,
      locked: allocateLocked || genreSlots === 0,
    },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-8">
      <div className="flex items-end justify-between gap-3">
        <h1 className="text-[34px] font-bold leading-tight">{monthNumber}月の練習</h1>
        <div className="mb-1 flex shrink-0 gap-2">
          <MonthButton label="前の月" onClick={() => onMonthChange(addMonths(month, -1))} flip />
          <MonthButton label="次の月" onClick={() => onMonthChange(addMonths(month, 1))} />
        </div>
      </div>

      {showRound ? (
        loading ? (
          <div className="h-[226px] animate-pulse rounded-[20px] bg-[var(--cell)]" aria-busy="true" />
        ) : (
          <RoundCard
            round={round}
            accepting={accepting}
            busy={busy}
            slotCount={slotCount}
            onClose={() => void closeAndAllocate()}
            onStart={() => onOpen("recruit")}
            onAllocate={() => onOpen(genreSlots ? "review" : "auto")}
            onDetail={() => onOpen("recruit")}
          />
        )
      ) : null}

      <section data-tour="coord-steps">
        <GroupHeader>流れ</GroupHeader>
        <ol className="overflow-hidden rounded-[20px] bg-[var(--cell)]">
          {rows.map((row, index) => {
            const number = index + 1 + (showRound && round ? 1 : 0);
            return (
              <li key={row.label}>
                <button
                  type="button"
                  disabled={row.locked}
                  onClick={() => onOpen(row.target)}
                  className="flex w-full items-center gap-3 pl-4 text-left enabled:active:bg-[var(--fill)]"
                >
                  <span
                    aria-hidden
                    className={`grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[13px] font-bold ${
                      row.done ? "bg-[var(--status-present-dot)] text-white" : "bg-[var(--fill)] text-[var(--muted)]"
                    }`}
                  >
                    {row.done ? <Check /> : index === 0 ? 1 : number}
                  </span>
                  <span
                    className={`flex min-h-[60px] min-w-0 flex-1 items-center gap-2 py-2 pr-4 ${
                      index > 0 ? "border-t border-[var(--separator)]" : ""
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[17px] ${row.locked ? "text-[var(--muted)]" : ""}`}>
                        {row.label}
                        {row.done ? <span className="sr-only">(済み)</span> : null}
                      </span>
                      <span className="block truncate text-[15px] text-[var(--muted)] tabular-nums">{row.sub}</span>
                    </span>
                    {row.locked ? null : <Chevron />}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

function RoundCard({
  round,
  accepting,
  busy,
  slotCount,
  onClose,
  onStart,
  onAllocate,
  onDetail,
}: {
  round: ScheduleRound | null;
  accepting: boolean;
  busy: boolean;
  slotCount: number;
  onClose: () => void;
  onStart: () => void;
  onAllocate: () => void;
  onDetail: () => void;
}) {
  if (!round) {
    return (
      <section className="space-y-3 rounded-[20px] bg-[var(--cell)] p-4">
        <p className="flex items-center gap-2.5 text-[17px] font-bold">
          <Tile>
            <Hourglass />
          </Tile>
          希望はまだ集めていません
        </p>
        <p className="text-[15px] text-[var(--muted)]">
          {slotCount ? "予約のコマを全員に聞いてから割り振ります。" : "先に予約を入れてください。"}
        </p>
        <button type="button" className={buttonClass} disabled={slotCount === 0} onClick={onStart}>
          希望を集める
        </button>
      </section>
    );
  }

  const ratio = round.memberCount ? Math.min(1, round.answeredCount / round.memberCount) : 0;
  return (
    <section className="rounded-[20px] bg-[var(--cell)] p-4">
      <button type="button" onClick={onDetail} className="block w-full text-left active:opacity-70">
        <span className="flex items-center gap-2.5 text-[17px] font-bold">
          <Tile>
            <Hourglass />
          </Tile>
          {accepting ? "希望を集めています" : "締め切りました"}
        </span>
        <span className="mt-3 flex items-baseline gap-1.5 tabular-nums">
          <span className="text-[44px] font-bold leading-none">{round.answeredCount}</span>
          <span className="text-[20px] font-semibold text-[var(--muted)]">/ {round.memberCount}人</span>
        </span>
        <span className="mt-4 block h-2 overflow-hidden rounded-full bg-[var(--fill)]" aria-hidden>
          <span
            className="block h-full rounded-full bg-[var(--tint-solid)] transition-[width] duration-500"
            style={{ width: `${ratio * 100}%` }}
          />
        </span>
        <span className="mt-3 flex items-center gap-1.5 text-[15px] text-[var(--muted)]">
          <Clock />
          {formatDateLabel(round.deadline)} 23:59まで
        </span>
      </button>
      <button
        type="button"
        className={`${buttonClass} mt-4`}
        disabled={busy}
        onClick={accepting ? onClose : onAllocate}
      >
        {busy ? "締め切っています…" : accepting ? "締め切って割り振る" : "割り振る"}
      </button>
    </section>
  );
}

function MonthButton({ label, onClick, flip = false }: { label: string; onClick: () => void; flip?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="glass glass-press grid h-9 w-9 place-items-center rounded-full"
    >
      <svg viewBox="0 0 8 14" width="7" height="12" aria-hidden className={flip ? "rotate-180" : ""}>
        <path d="M1.5 1.5L6.5 7l-5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

function Tile({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--fill)]">
      {children}
    </span>
  );
}

function Hourglass() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 3h10M7 21h10M8 3c0 4 4 6 4 9s-4 5-4 9M16 3c0 4-4 6-4 9s4 5 4 9" />
    </svg>
  );
}

function Clock() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}

function Chevron() {
  return (
    <svg viewBox="0 0 8 14" width="7" height="12" aria-hidden className="shrink-0 text-[var(--muted)] opacity-60">
      <path d="M1.5 1.5L6.5 7l-5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
