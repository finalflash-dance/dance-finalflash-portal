"use client";

import Link from "next/link";
import { useState } from "react";
import Papa from "papaparse";

import { ErrorMessage, inputClass, mediumButtonClass } from "@/components/ui";
import type { Room } from "@/lib/constants";
import {
  groupUsageDays, historyCsvRows, usageDays, usageTotals, USAGE_LABELS,
  type FacilityHistory, type HistoryFilters, type UsageEntry, type UsageSide, type View,
} from "@/lib/facility-history";
import { CIRCLE_EVENT_COLOR, GENRE_COLORS, type GenreCode } from "@/lib/constants";
import { addMonths, endOfMonth, formatDateLabel, startOfMonth } from "@/lib/time";

const VIEWS: { key: View; label: string }[] = [
  { key: "usage", label: "使用記録" },
  { key: "summary", label: "集計グラフ" },
  { key: "matrix", label: "日×部屋" },
  { key: "timeline", label: "明細タイムライン" },
];

const USAGE_STYLE: Record<UsageEntry["kind"], { chip: string; dot: string }> = {
  official: { chip: "bg-[var(--fill)] text-[var(--info)]", dot: "bg-[var(--info)]" },
  claim_genre: { chip: "bg-[var(--success-bg)] text-[var(--success-fg)]", dot: "bg-[var(--success-fg)]" },
  claim_number: { chip: "bg-[var(--status-partial-bg)] text-[var(--status-partial-fg)]", dot: "bg-[var(--status-partial-fg)]" },
  claim_battle: { chip: "bg-[var(--fill)] text-[var(--foreground)]", dot: "bg-[#b8860b]" },
  claim_session: { chip: "bg-[var(--fill)] text-[var(--foreground)]", dot: "bg-[#b8860b]" },
  legacy: { chip: "bg-[var(--fill)] text-[var(--muted)]", dot: "bg-[var(--muted)]" },
};

function query(filters: HistoryFilters) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    if (value) params.set(name, String(value));
  }
  return params.toString();
}

function minutesLabel(minutes: number) {
  return minutes < 60 ? `${minutes}分` : `${Math.floor(minutes / 60)}時間${minutes % 60 ? `${minutes % 60}分` : ""}`;
}

export function HistoryClient({ today, filters, rooms, data, error, path = "/history" }: {
  today: string;
  filters: HistoryFilters;
  rooms: readonly Room[];
  data: FacilityHistory;
  error: string | null;
  path?: string;
}) {
  const [section, setSection] = useState(filters.section);
  const [room, setRoom] = useState(filters.room ?? "");
  const currentMonth = startOfMonth(today);
  const month = startOfMonth(filters.from);
  const buildingNames = [...new Set(rooms.map((item) => item.section))];
  const roomChoices = rooms.filter((item) => !section || item.section === section);

  function monthHref(step: number) {
    const from = addMonths(month, step);
    return `${path}?${query({ ...filters, from, to: endOfMonth(from) > today ? today : endOfMonth(from) })}`;
  }

  function exportCsv() {
    const csv = Papa.unparse({
      fields: ["日付", "曜日", "建物", "部屋", "開始", "終了", "分数", "区分", "団体", "申請者", "メモ"],
      data: historyCsvRows(data.entries),
    }, { escapeFormulae: true });
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `施設利用履歴_${filters.from}_${filters.to}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[28px] font-bold leading-tight">使用記録</h1>
        <button
          type="button"
          onClick={exportCsv}
          disabled={!data.entries.length}
          className="glass glass-press flex h-10 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold disabled:opacity-40"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
          </svg>
          書き出す
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--cell)] px-3 py-2">
        <Link href={monthHref(-1)} aria-label="前の月" className={mediumButtonClass}>‹</Link>
        <p className="text-[17px] font-semibold tabular-nums">{month.slice(0, 4)}年{Number(month.slice(5, 7))}月</p>
        {month < currentMonth ? <Link href={monthHref(1)} aria-label="次の月" className={mediumButtonClass}>›</Link> : (
          <button type="button" aria-label="次の月" disabled className={mediumButtonClass}>›</button>
        )}
      </div>

      <nav aria-label="使用記録の表示" className="grid grid-cols-4 gap-1 rounded-xl bg-[var(--fill)] p-1">
        {VIEWS.map(({ key, label }) => (
          <Link key={key} href={`${path}?${query({ ...filters, view: key })}`} aria-current={key === filters.view ? "page" : undefined}
            className="grid min-h-11 place-items-center rounded-lg px-1 text-center text-[13px] font-semibold text-[var(--muted)] transition-colors aria-[current=page]:bg-[var(--cell)] aria-[current=page]:text-[var(--foreground)] aria-[current=page]:shadow-[0_1px_3px_rgba(0,0,0,0.1)]"
          >{label}</Link>
        ))}
      </nav>

      {/* 使用記録では細かい条件は畳んでおく (v1.65)。月と ジャンル / ナンバー で足りる */}
      <details open={filters.view !== "usage" ? true : undefined} className="group rounded-2xl bg-[var(--cell)]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
          条件
          <span aria-hidden className="text-[var(--muted)] transition-transform duration-300 group-open:rotate-90">›</span>
        </summary>
      <form action={path} className="grid grid-cols-2 items-end gap-3 px-3 pb-3 sm:grid-cols-3">
        <input type="hidden" name="view" value={filters.view} />
        <input type="hidden" name="side" value={filters.side} />
        <label className="min-w-0 text-[13px] font-medium">
          開始日
          <input name="from" type="date" defaultValue={filters.from} max={today} min="0001-01-01" required className={inputClass} />
        </label>
        <label className="min-w-0 text-[13px] font-medium">
          終了日
          <input name="to" type="date" defaultValue={filters.to} max={today} min="0001-01-01" required className={inputClass} />
        </label>
        <label className="min-w-0 text-[13px] font-medium">
          建物
          <select name="section" value={section} className={inputClass} onChange={(event) => {
            setSection(event.target.value);
            setRoom("");
          }}>
            <option value="">すべての建物</option>
            {buildingNames.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-[13px] font-medium">
          部屋
          <select name="room" value={room} onChange={(event) => setRoom(event.target.value)} className={inputClass}>
            <option value="">すべての部屋</option>
            {roomChoices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-[13px] font-medium">
          区分
          <select name="kind" defaultValue={filters.kind} className={inputClass}>
            <option value="">すべての区分</option>
            {Object.entries(USAGE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-[13px] font-medium">
          団体名
          <input type="search" name="group" defaultValue={filters.group} maxLength={100} placeholder="団体名で検索" className={inputClass} />
        </label>
        <button type="submit" className={mediumButtonClass}>絞り込む</button>
      </form>
      </details>

      <ErrorMessage>{error}</ErrorMessage>
      {!error && filters.view === "usage" ? (
        <Usage
          entries={data.entries}
          side={filters.side}
          month={month}
          sideHref={(side) => `${path}?${query({ ...filters, side })}`}
          groupHref={(group) => `${path}?${query({ ...filters, view: "timeline", group })}`}
        />
      ) : null}
      {!error && filters.view === "summary" ? <Summary data={data} /> : null}
      {!error && filters.view === "matrix" ? <Matrix entries={data.entries} rooms={rooms} /> : null}
      {!error && filters.view === "timeline" ? (
        <Timeline entries={data.entries} />
      ) : null}
    </main>
  );
}

/**
 * ジャンル・ナンバーの使用記録 (SPEC §6.10 / v1.65)。
 * 上で ジャンル / ナンバー を選び、月の合計と日ごとの一覧を出す
 */
function Usage({ entries, side, month, sideHref, groupHref }: {
  entries: UsageEntry[];
  side: UsageSide;
  month: string;
  sideHref: (side: UsageSide) => string;
  groupHref: (group: string) => string;
}) {
  const totals = usageTotals(entries, side);
  const days = usageDays(entries, side);
  const sides: { key: UsageSide; label: string }[] = [
    { key: "genre", label: "ジャンル" },
    { key: "number", label: "ナンバー" },
    { key: "event", label: "イベント" },
  ];
  const index = sides.findIndex((item) => item.key === side);
  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="使った団体" className="relative grid w-72 grid-cols-3 rounded-[9px] bg-[var(--fill)] p-0.5">
        <span
          aria-hidden
          className="glass-thumb absolute bottom-0.5 top-0.5 rounded-[7px] transition-transform duration-[320ms] ease-[var(--ease-smooth)]"
          style={{ left: 2, width: "calc((100% - 4px) / 3)", transform: `translateX(${index * 100}%)` }}
        />
        {sides.map(({ key, label }) => (
          <Link
            key={key}
            href={sideHref(key)}
            role="tab"
            aria-selected={key === side}
            replace
            scroll={false}
            className={`relative z-10 grid h-9 place-items-center text-[14px] ${key === side ? "font-semibold" : "font-medium"}`}
          >
            {label}
          </Link>
        ))}
      </div>

      <section>
        <h2 className="px-4 pb-1.5 text-[13px] text-[var(--muted)]">{Number(month.slice(5, 7))}月の合計</h2>
        {totals.length === 0 ? (
          <p className="rounded-2xl bg-[var(--cell)] px-4 py-6 text-center text-[15px] text-[var(--muted)]">記録はありません</p>
        ) : (
          <ul className="overflow-hidden rounded-2xl bg-[var(--cell)]">
            {totals.map((total, i) => (
              <li key={total.name} className={i > 0 ? "border-t border-[var(--separator)] ml-10" : ""}>
                <Link
                  href={groupHref(total.name)}
                  className={`flex min-h-12 items-center gap-3 pr-4 active:bg-[var(--fill)] ${i > 0 ? "-ml-10 pl-4" : "pl-4"}`}
                >
                  <UsageDot name={total.name} side={side} />
                  <span className="min-w-0 flex-1 truncate text-[16px]">{total.name}</span>
                  <span className="shrink-0 text-[14px] tabular-nums text-[var(--muted)]">
                    {total.count}回・{minutesLabel(total.minutes)}
                  </span>
                  <span aria-hidden className="text-[var(--muted)]">›</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {days.map(([date, rows]) => (
        <section key={date} className="rise-in">
          <h2 className="px-4 pb-1.5 text-[13px] text-[var(--muted)]">{formatDateLabel(date)}</h2>
          <ul className="overflow-hidden rounded-2xl bg-[var(--cell)]">
            {rows.map((row, i) => (
              <li key={row.key} className={`flex items-center gap-3 px-4 py-2.5 ${i > 0 ? "border-t border-[var(--separator)]" : ""}`}>
                <span className="w-12 shrink-0 text-right tabular-nums leading-tight">
                  <span className="block text-[15px] font-semibold">{row.start_time.slice(0, 5)}</span>
                  <span className="block text-[12px] text-[var(--muted)]">{row.end_time.slice(0, 5)}</span>
                </span>
                <UsageDot name={row.name} side={side} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[16px]">{row.name}</span>
                  <span className="block truncate text-[13px] text-[var(--muted)]">{row.rooms.join("・")}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function UsageDot({ name, side }: { name: string; side: UsageSide }) {
  const color = side === "genre" ? GENRE_COLORS[name as GenreCode]?.bg : undefined;
  return (
    <span
      aria-hidden
      className="h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: color ?? (side === "event" ? CIRCLE_EVENT_COLOR.bg : "var(--tint)") }}
    />
  );
}

function Summary({ data }: { data: FacilityHistory }) {
  const groups = new Map<string, { kind: UsageEntry["kind"]; name: string; minutes: number; count: number }>();
  for (const entry of data.entries) {
    const name = entry.group_name ?? USAGE_LABELS[entry.kind];
    const key = `${entry.kind}:${name}`;
    const previous = groups.get(key);
    groups.set(key, { kind: entry.kind, name, minutes: (previous?.minutes ?? 0) + entry.minutes, count: (previous?.count ?? 0) + 1 });
  }
  const ordered = [...groups.entries()].sort(([, a], [, b]) => b.minutes - a.minutes);
  const max = Math.max(1, ...ordered.map(([, value]) => value.minutes));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="space-y-3 rounded-2xl bg-[var(--cell)] p-4">
        <h2 className="text-[17px] font-semibold">団体別の利用</h2>
        {groups.size === 0 ? <Empty /> : null}
        <ul className="space-y-3">
          {ordered.map(([key, { kind, name, minutes, count }]) => (
            <li key={key} className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="break-all text-[14px] font-semibold">{name} <UsageChip kind={kind} /></span>
                <span className="text-[13px] tabular-nums text-[var(--muted)]">{count}件・{minutesLabel(minutes)}</span>
              </div>
              <div aria-hidden className="h-2 overflow-hidden rounded-full bg-[var(--fill)]">
                <div className={`h-full rounded-full ${USAGE_STYLE[kind].dot}`} style={{ width: `${100 * minutes / max}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-3 rounded-2xl bg-[var(--cell)] p-4">
        <h2 className="text-[17px] font-semibold">部屋別の稼働率</h2>
        {data.rooms.length === 0 ? <Empty /> : null}
        <ul className="space-y-3">
          {data.rooms.map((room) => {
            const total = Math.max(1, room.reserved_minutes, room.used_minutes);
            const unused = Math.max(0, room.reserved_minutes - room.used_minutes);
            const percent = Math.round(room.used_minutes * 100 / total);
            return (
              <li key={room.room_id} className="space-y-1">
                <div className="flex justify-between gap-2 text-[14px] font-semibold"><span>{room.room}</span><span>{percent}%</span></div>
                <div aria-hidden className="flex h-2.5 overflow-hidden rounded-full bg-[var(--fill)]">
                  <div className="bg-[var(--success-fg)]" style={{ width: `${100 * room.matching_minutes / total}%` }} />
                  <div className="bg-[var(--info)]" style={{ width: `${100 * (room.used_minutes - room.matching_minutes) / total}%` }} />
                </div>
                <p className="text-[12px] tabular-nums text-[var(--muted)]">
                  利用 {minutesLabel(room.used_minutes)}・未利用 {minutesLabel(unused)}
                  {room.matching_minutes !== room.used_minutes ? `・条件に一致 ${minutesLabel(room.matching_minutes)}` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function Matrix({ entries, rooms }: { entries: UsageEntry[]; rooms: readonly Room[] }) {
  if (entries.length === 0) return <Empty />;
  const roomIds = new Set(entries.map((entry) => entry.room_id));
  const columns = rooms.filter((room) => roomIds.has(room.id));
  return (
    <div className="overflow-x-auto rounded-2xl bg-[var(--cell)]" data-no-swipe>
      <table className="w-full border-separate border-spacing-0 text-left">
        <caption className="sr-only">日付と部屋別の利用時間</caption>
        <thead>
          <tr className="bg-[var(--fill)] text-[13px]">
            <th scope="col" className="sticky left-0 min-w-24 bg-[var(--cell)] px-3 py-2">日付</th>
            {columns.map((room) => (
              <th key={room.id} scope="col" className="min-w-32 px-2 py-2">
                <span className="block text-[12px] font-normal text-[var(--muted)]">{room.section}</span>{room.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groupUsageDays(entries).map(([date, items]) => {
            const byRoom = new Map<number, UsageEntry[]>();
            for (const item of items) {
              const list = byRoom.get(item.room_id);
              if (list) list.push(item);
              else byRoom.set(item.room_id, [item]);
            }
            return (
              <tr key={date}>
                <th scope="row" className="sticky left-0 border-t border-[var(--separator)] bg-[var(--cell)] px-3 py-2 align-top text-[13px]">{formatDateLabel(date)}</th>
                {columns.map((room) => (
                  <td key={room.id} className="space-y-1 border-t border-[var(--separator)] p-1.5 align-top">
                    {byRoom.get(room.id)?.map((entry) => (
                      <div key={entry.id} className={`rounded-lg px-2 py-1 text-[12px] ${USAGE_STYLE[entry.kind].chip}`}>
                        <span className="block tabular-nums">{entry.start_time.slice(0, 5)}〜{entry.end_time.slice(0, 5)}</span>
                        <span className="block break-words font-semibold">{entry.group_name ?? USAGE_LABELS[entry.kind]}</span>
                        <span>{USAGE_LABELS[entry.kind]}</span>
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Timeline({ entries }: { entries: UsageEntry[] }) {
  const [count, setCount] = useState(30);
  return (
    <section className="space-y-4">
      <h2 className="font-semibold">明細 <span className="text-[13px] text-[var(--muted)]">{entries.length}件</span></h2>
      {!entries.length ? <Empty /> : null}
      {groupUsageDays(entries.slice(0, count)).map(([date, items]) => (
        <section key={date} className="space-y-2">
          <h3 className="text-[14px] font-semibold text-[var(--muted)]">{formatDateLabel(date)}</h3>
          <ul className="space-y-2">
            {items.map((entry) => (
              <li key={entry.id} className="space-y-1 rounded-xl bg-[var(--cell)] px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <UsageChip kind={entry.kind} />
                  <span className="break-all text-[15px] font-semibold">{entry.group_name ?? entry.room}</span>
                </div>
                <p className="text-[13px] tabular-nums text-[var(--muted)]">
                  {entry.start_time.slice(0, 5)}〜{entry.end_time.slice(0, 5)}・{minutesLabel(entry.minutes)}・{entry.section} / {entry.room}
                </p>
                {entry.applicant ? <p className="break-words text-[13px] text-[var(--muted)]">申請者 {entry.applicant}</p> : null}
                {entry.note ? <p className="whitespace-pre-wrap break-words text-[14px]">{entry.note}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {entries.length > count ? <button type="button" className={mediumButtonClass} onClick={() => setCount(count + 30)}>さらに30件</button> : null}
    </section>
  );
}

function UsageChip({ kind }: { kind: UsageEntry["kind"] }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[12px] font-semibold ${USAGE_STYLE[kind].chip}`}>{USAGE_LABELS[kind]}</span>;
}

function Empty() {
  return <p className="text-[14px] text-[var(--muted)]">該当する履歴はありません</p>;
}
