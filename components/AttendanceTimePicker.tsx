"use client";

import { useMemo } from "react";

import { TimeWheel } from "@/components/TimeWheel";
import { attendanceTimeOptions, minutesIntoSlot } from "@/lib/attendance";
import { eventBlockStyle } from "@/lib/event-style";
import { fromMinutes, toMinutes } from "@/lib/time";

/**
 * 遅刻・早退の時刻のダイヤル (SPEC.md §6.4.2 / v1.74)
 *
 * Haru「出欠の早退と遅刻も同じダイヤル式のUIにして1分単位で刻めるようにして。
 * 左のUIは実際のコマのものでいいよ」。
 *
 * 右は申請シートと同じ時と分の輪 (分は1分刻み)。左はその練習のコマ1つだけを
 * ホームの表と同じ描き方 (時刻の目盛り・角丸・予定の色) で出し、
 * いる時間 (遅刻は到着から終わりまで、早退は始まりから退出まで) を申請シートと同じ青で重ねる。
 * ダイヤルを回すと一緒に動く。
 */
const BAR_HEIGHT = 220;

export function AttendanceTimePicker({
  status,
  title,
  color,
  startTime,
  endTime,
  value,
  disabled,
  onChange,
}: {
  status: "late" | "leave_early";
  title: string;
  /** 予定の色。分からなければアプリの青 */
  color?: string;
  startTime: string;
  endTime: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const options = useMemo(() => attendanceTimeOptions(startTime, endTime), [startTime, endTime]);
  const label = status === "late" ? "到着" : "退出";

  return (
    <div className={`flex gap-3 ${disabled ? "pointer-events-none opacity-60" : ""}`}>
      <SlotBar
        status={status}
        title={title}
        color={color ?? "var(--primary)"}
        startTime={startTime}
        endTime={endTime}
        value={value}
      />
      <div className="min-w-0 flex-1">
        <TimeWheel label={`${label}の時刻`} options={options} value={value} onChange={onChange} />
        <p className="mt-2 text-[13px] tabular-nums text-[var(--muted)]">
          {status === "late" ? `${value}から参加` : `${value}まで参加`}
        </p>
      </div>
    </div>
  );
}

/** 練習のコマ1つと、いる時間の重ね (申請シートの帯と同じ描き方) */
function SlotBar({
  status,
  title,
  color,
  startTime,
  endTime,
  value,
}: {
  status: "late" | "leave_early";
  title: string;
  color: string;
  startTime: string;
  endTime: string;
  value: string;
}) {
  const start = toMinutes(startTime);
  const length = minutesIntoSlot(endTime, startTime) || 24 * 60;
  const end = start + length;
  const barStart = Math.floor(start / 60) * 60;
  const barEnd = Math.ceil(end / 60) * 60;
  const span = Math.max(60, barEnd - barStart);
  const scale = BAR_HEIGHT / span;
  const top = (minutes: number) => (minutes - barStart) * scale;

  const labelEvery = span > 6 * 60 ? 120 : 60;
  const hourMarks: number[] = [];
  for (let m = barStart; m <= barEnd; m += 60) hourMarks.push(m);

  // いる時間 (遅刻: 到着〜終わり / 早退: 始まり〜退出)
  const at = start + minutesIntoSlot(value, startTime);
  const hereStart = status === "late" ? at : start;
  const hereEnd = status === "late" ? end : at;
  const hereHeight = Math.max(4, (hereEnd - hereStart) * scale - 2);
  const slotHeight = (end - start) * scale - 2;

  return (
    <div className="shrink-0 rounded-2xl bg-[var(--cell)] py-2 pr-1.5" aria-hidden>
      <div className="flex" style={{ height: BAR_HEIGHT }}>
        <div className="relative w-9 shrink-0">
          {hourMarks
            .filter((m) => (m - barStart) % labelEvery === 0)
            .map((m) => (
              <span
                key={m}
                className="absolute right-1 -translate-y-1/2 text-[11px] leading-none tabular-nums text-[var(--muted)]"
                style={{ top: top(m) }}
              >
                {fromMinutes(m % (24 * 60))}
              </span>
            ))}
        </div>
        <div className="relative w-[68px]">
          {hourMarks.map((m) => (
            <div
              key={`line-${m}`}
              className="absolute inset-x-0 border-t border-[var(--separator)]"
              style={{ top: top(m) }}
            />
          ))}
          {/* 練習のコマ (いない時間はうすく見える) */}
          <div
            className="absolute inset-x-[2px] overflow-hidden rounded-[8px] px-1 py-0.5 text-[10px] font-bold leading-tight"
            style={{ top: top(start) + 1, height: slotHeight, ...eventBlockStyle(color, true) }}
          >
            {status === "leave_early" && slotHeight >= 18 ? (
              <span className="absolute inset-x-1 bottom-0.5 truncate">{title}</span>
            ) : slotHeight >= 18 ? (
              <span className="block truncate">{title}</span>
            ) : null}
          </div>
          {/* いる時間。ダイヤルを回すと一緒に動く */}
          <div
            className="absolute inset-x-[2px] overflow-hidden rounded-[8px] bg-[var(--primary)] px-1 py-0.5 text-[10px] leading-tight text-[var(--primary-fg)] shadow-sm transition-[top,height] duration-150"
            style={{ top: top(hereStart) + 1, height: hereHeight }}
          >
            {hereHeight >= 18 ? <span className="block truncate font-bold">参加</span> : null}
            {hereHeight >= 44 ? (
              <span className="block tabular-nums opacity-90">
                {fromMinutes(hereStart % (24 * 60))}
                <span className="block">〜{fromMinutes(hereEnd % (24 * 60))}</span>
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
