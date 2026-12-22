"use client";

import { GroupHeader, actionButtonClass } from "@/components/ui";
import type { ScheduleRound } from "@/lib/scheduling/round";
import { addMonths, formatDateLabel, parseDate } from "@/lib/time";
import type { DateString } from "@/lib/types";

/**
 * 折衝の最初の画面 (SPEC.md §6.2 / v1.67・v1.85)
 *
 * 上のカードに**いまやることを1つだけ**主ボタンで出し、下に4つの手順を並べる。
 * 手順の数と番号はいつも同じ (1 予約を入れる → 2 希望を集める → 3 割り振る → 4 公開する)。
 */
export type OverviewTarget = "import" | "recruit" | "auto" | "review" | "publish";

export function CoordinatorOverview({
  month,
  onMonthChange,
  round,
  loading,
  accepting,
  showRound,
  reservationCount,
  genreSlots,
  drafts,
  reflected,
  onOpen,
}: {
  month: DateString;
  onMonthChange: (month: DateString) => void;
  round: ScheduleRound | null;
  loading: boolean;
  accepting: boolean;
  /** 日程調整の表がある DB か (0028 から) */
  showRound: boolean;
  /** 入れた予約の数。コマを割り振る前でも数える (v1.85) */
  reservationCount: number;
  /** 割り振ったコマの数 */
  genreSlots: number;
  /** まだ公開していないコマの数 */
  drafts: number;
  reflected: boolean;
  onOpen: (target: OverviewTarget) => void;
}) {
  const monthNumber = parseDate(month).month;
  const hasReservations = reservationCount > 0;
  const allocateLocked = !hasReservations || (showRound && accepting);
  const allocateTarget: OverviewTarget = drafts || genreSlots ? "review" : "auto";

  const rows: { target: OverviewTarget; label: string; sub: string; done: boolean; locked: boolean }[] = [
    {
      target: "import",
      label: "予約を入れる",
      sub: hasReservations ? `${reservationCount}件` : "まだ入れていません",
      done: hasReservations,
      locked: false,
    },
    ...(showRound
      ? [
          {
            target: "recruit" as const,
            label: "希望を集める",
            sub: round
              ? `${round.answeredCount}/${round.memberCount}人・${formatDateLabel(round.deadline)}まで`
              : genreSlots
                ? "集めていません"
                : "全員に出られる日を聞きます",
            done: round !== null && !accepting,
            locked: !hasReservations,
          },
        ]
      : []),
    {
      target: allocateTarget,
      label: "割り振る",
      sub: genreSlots ? `${genreSlots}コマ` : accepting ? "締め切ったあと" : "まだ割り振っていません",
      done: genreSlots > 0,
      locked: allocateLocked,
    },
    {
      target: "publish",
      label: "公開する",
      sub: reflected ? "公開しました" : drafts && genreSlots ? `下書き${drafts}コマ` : "全員の予定に入ります",
      done: reflected,
      locked: allocateLocked || genreSlots === 0,
    },
  ];

  const next = nextAction({ round, accepting, showRound, hasReservations, genreSlots, reflected });

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-8">
      <div className="flex items-end justify-between gap-3">
        <h1 className="text-[34px] font-bold leading-tight">{monthNumber}月の練習</h1>
        <div className="mb-1 flex shrink-0 gap-2">
          <MonthButton label="前の月" onClick={() => onMonthChange(addMonths(month, -1))} flip />
          <MonthButton label="次の月" onClick={() => onMonthChange(addMonths(month, 1))} />
        </div>
      </div>

      {loading ? (
        <div className="h-[168px] animate-pulse rounded-[20px] bg-[var(--cell)]" aria-busy="true" />
      ) : (
        <section aria-label="次にやること" className="rounded-[20px] bg-[var(--cell)] px-5 py-6 text-center">
          <p className="text-[20px] font-bold">{next.title}</p>
          {next.detail ? (
            <p className="mt-1 text-[15px] text-[var(--muted)] tabular-nums">{next.detail}</p>
          ) : null}
          {next.target ? (
            <button type="button" className={`${actionButtonClass} mt-5`} onClick={() => onOpen(next.target!)}>
              {next.button}
            </button>
          ) : null}
        </section>
      )}

      <section data-tour="coord-steps">
        <GroupHeader>手順</GroupHeader>
        <ol className="overflow-hidden rounded-[20px] bg-[var(--cell)]" aria-busy={loading}>
          {rows.map((row, index) => (
            <li key={row.label}>
              <button
                type="button"
                disabled={row.locked || loading}
                onClick={() => onOpen(row.target)}
                className="flex w-full items-center gap-3 pl-4 text-left enabled:active:bg-[var(--fill)]"
              >
                <span
                  aria-hidden
                  className={`grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[13px] font-bold ${
                    row.done ? "bg-[var(--status-present-dot)] text-white" : "bg-[var(--fill)] text-[var(--muted)]"
                  }`}
                >
                  {row.done ? <Check /> : index + 1}
                </span>
                <span
                  className={`flex min-h-[60px] min-w-0 flex-1 items-center gap-2 py-2 pr-4 ${
                    index > 0 ? "border-t border-[var(--separator)]" : ""
                  }`}
                >
                  <span className={`min-w-0 flex-1 text-[17px] ${row.locked ? "text-[var(--muted)]" : ""}`}>
                    {row.label}
                    {row.done ? <span className="sr-only">(済み)</span> : null}
                  </span>
                  <span className="truncate text-[15px] text-[var(--muted)] tabular-nums">{loading ? "" : row.sub}</span>
                  {row.locked ? null : <Chevron />}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/** いまやることを1つに決める。公開が終わった月には何も出さない */
function nextAction({
  round,
  accepting,
  showRound,
  hasReservations,
  genreSlots,
  reflected,
}: {
  round: ScheduleRound | null;
  accepting: boolean;
  showRound: boolean;
  hasReservations: boolean;
  genreSlots: number;
  reflected: boolean;
}): { title: string; detail?: string; button?: string; target?: OverviewTarget } {
  if (!hasReservations) return { title: "施設の予約を入れましょう", button: "予約を入れる", target: "import" };
  if (genreSlots > 0 && reflected) return { title: "公開しました", detail: "直すときは「割り振る」から" };
  if (genreSlots > 0 && !accepting) {
    return { title: "下書きができています", button: "確かめて公開する", target: "publish" };
  }
  if (round && accepting) {
    return {
      title: `${round.answeredCount}/${round.memberCount}人が答えました`,
      detail: `締切 ${formatDateLabel(round.deadline)}`,
      button: "回答を見る",
      target: "recruit",
    };
  }
  if (round || !showRound) return { title: "割り振りを始められます", button: "割り振る", target: "auto" };
  return { title: "予約が入りました", button: "希望を集める", target: "recruit" };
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
