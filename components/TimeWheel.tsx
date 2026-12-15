"use client";

import { useEffect, useId, useMemo, useRef } from "react";

/**
 * 時刻のダイヤル (SPEC.md §6.1 / v1.73)
 *
 * 空き時間の申請で、開始・終了をプルダウンではなく指で回して選ぶ。
 * 時と分の2つの輪に分け、選べる時刻 (`options`) に無い組み合わせは出さない。
 * 輪はスクロールのスナップで動かし、止まったところの値を選ぶ。行を押してもその値になる。
 */
const ITEM_HEIGHT = 40;
const VISIBLE_ROWS = 5;
const SETTLE_MS = 120;

export function TimeWheel({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  /** 選べる時刻 ("HH:MM")。昇順 */
  options: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const hours = useMemo(
    () => Array.from(new Set(options.map((time) => time.slice(0, 2)))),
    [options],
  );
  const hour = value.slice(0, 2);
  const minute = value.slice(3, 5);
  const minutes = useMemo(
    () => options.filter((time) => time.startsWith(`${hour}:`)).map((time) => time.slice(3, 5)),
    [options, hour],
  );

  function changeHour(nextHour: string) {
    const candidates = options.filter((time) => time.startsWith(`${nextHour}:`));
    if (candidates.length === 0) return;
    // 同じ分があればそのまま、無ければいちばん近い分にする
    const same = candidates.find((time) => time.slice(3, 5) === minute);
    const nearest =
      same ??
      candidates.reduce((best, time) =>
        Math.abs(Number(time.slice(3, 5)) - Number(minute)) <
        Math.abs(Number(best.slice(3, 5)) - Number(minute))
          ? time
          : best,
      );
    if (nearest !== value) onChange(nearest);
  }

  function changeMinute(nextMinute: string) {
    const next = `${hour}:${nextMinute}`;
    if (next !== value && options.includes(next)) onChange(next);
  }

  return (
    <div>
      <span className="text-[15px] font-medium">{label}</span>
      <div className="relative mt-1 flex items-stretch rounded-xl bg-[var(--cell)] px-1">
        {/* 真ん中の選ばれている行の帯 */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-1 rounded-lg bg-[var(--background)]"
          style={{ top: ITEM_HEIGHT * 2, height: ITEM_HEIGHT }}
        />
        <WheelColumn
          label={`${label}の時`}
          items={hours}
          value={hour}
          format={(item) => item}
          onChange={changeHour}
        />
        <span
          aria-hidden
          className="relative self-center text-[20px] font-semibold tabular-nums"
        >
          :
        </span>
        <WheelColumn
          label={`${label}の分`}
          items={minutes}
          value={minute}
          format={(item) => item}
          onChange={changeMinute}
        />
      </div>
    </div>
  );
}

function WheelColumn({
  label,
  items,
  value,
  format,
  onChange,
}: {
  label: string;
  items: string[];
  value: string;
  format: (item: string) => string;
  onChange: (item: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const settleTimer = useRef<number | null>(null);
  const firstScroll = useRef(true);
  const id = useId();
  const index = Math.max(0, items.indexOf(value));

  // 値や選べる行が変わったら、その行を真ん中に回す
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const top = index * ITEM_HEIGHT;
    if (Math.abs(el.scrollTop - top) < 1) return;
    el.scrollTo({ top, behavior: firstScroll.current ? "auto" : "smooth" });
    firstScroll.current = false;
  }, [index, items]);

  useEffect(
    () => () => {
      if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    },
    [],
  );

  function onScroll() {
    if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      const el = ref.current;
      if (!el || items.length === 0) return;
      const next = Math.min(items.length - 1, Math.max(0, Math.round(el.scrollTop / ITEM_HEIGHT)));
      if (items[next] !== value) onChange(items[next]);
    }, SETTLE_MS);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowDown" && index < items.length - 1) {
      event.preventDefault();
      onChange(items[index + 1]);
    } else if (event.key === "ArrowUp" && index > 0) {
      event.preventDefault();
      onChange(items[index - 1]);
    }
  }

  const pad = ITEM_HEIGHT * Math.floor(VISIBLE_ROWS / 2);

  return (
    <div className="relative flex min-w-0 flex-1 items-center">
      <div
        ref={ref}
        role="listbox"
        tabIndex={0}
        aria-label={label}
        aria-activedescendant={`${id}-${index}`}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        className="wheel-scroll relative w-full snap-y snap-mandatory overflow-y-scroll overscroll-contain outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{
          height: ITEM_HEIGHT * VISIBLE_ROWS,
          touchAction: "pan-y",
          maskImage:
            "linear-gradient(to bottom, transparent, black 30%, black 70%, transparent)",
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent, black 30%, black 70%, transparent)",
        }}
      >
        <div style={{ height: pad }} aria-hidden />
        {items.map((item, i) => (
          <div
            key={item}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === index}
            onClick={() => {
              if (item !== value) onChange(item);
            }}
            className={`flex snap-center items-center justify-center text-[20px] tabular-nums ${
              i === index ? "font-semibold text-[var(--foreground)]" : "text-[var(--muted)]"
            }`}
            style={{ height: ITEM_HEIGHT }}
          >
            {format(item)}
          </div>
        ))}
        <div style={{ height: pad }} aria-hidden />
      </div>
    </div>
  );
}
