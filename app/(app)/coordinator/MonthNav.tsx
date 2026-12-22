"use client";

import { addMonths, parseDate } from "@/lib/time";
import type { DateString } from "@/lib/types";

/** 見出しの横の月送り。折衝のどの画面でも同じ形にする (v1.85) */
export function MonthNav({
  month,
  onChange,
  showMonth = true,
}: {
  /** 'YYYY-MM-01' */
  month: DateString;
  onChange: (month: DateString) => void;
  /** 見出しに月が入っている画面では、間の月を出さない */
  showMonth?: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <MonthButton label="前の月" onClick={() => onChange(addMonths(month, -1))} flip />
      {showMonth ? (
        <p aria-live="polite" className="min-w-[44px] text-center text-[17px] font-semibold tabular-nums">
          {parseDate(month).month}月
        </p>
      ) : null}
      <MonthButton label="次の月" onClick={() => onChange(addMonths(month, 1))} />
    </div>
  );
}

function MonthButton({ label, onClick, flip = false }: { label: string; onClick: () => void; flip?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      // 見た目は36px、押せる範囲は44px
      className="glass glass-press relative grid h-9 w-9 place-items-center rounded-full after:absolute after:-inset-1"
    >
      <svg viewBox="0 0 8 14" width="7" height="12" aria-hidden className={flip ? "rotate-180" : ""}>
        <path d="M1.5 1.5L6.5 7l-5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
