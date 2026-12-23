"use client";

import { useEffect, useMemo, useState } from "react";

import { RollingNumber } from "@/components/motion/RollingNumber";
import { ErrorMessage } from "@/components/ui";
import { ATTENDANCE_LABELS, attendsByDefault, countAttendance } from "@/lib/attendance";
import { dbErrorMessage } from "@/lib/error-message";
import { useSchemaV2 } from "@/lib/schema-context";
import { splitMemberName } from "@/lib/member-name";
import { isMissingRelation } from "@/lib/schema-errors";
import { createClient } from "@/lib/supabase/client";
import { formatDateLabel, todayInTokyo } from "@/lib/time";
import type { AttendanceStatus } from "@/lib/types";

/**
 * ナンバーの出欠表 (SPEC.md §6.3 / v1.35 / v1.58)。
 *
 * 縦にメンバー・横に日程を並べ、交わるところに出欠を出す。コレオ・主催が
 * 「誰がいつ来られないか」を、日程を1つずつ開かずに1枚で見るため。
 * 通常のナンバー練 (`number_event_id`) に加えて空き申請 (`claim_id`) も統合する。
 * 見えるのはそのナンバーのメンバーと 3役(admin) だけ (RLS `sel_att`)。
 */

interface Row {
  user_id: string;
  number_event_id: string | null;
  claim_id?: string | null;
  status: AttendanceStatus;
  time_value: string | null;
  reason?: string | null;
}

export function AttendanceTable({
  events,
  members,
}: {
  events: { id: string; date: string; startTime: string; source?: "event" | "claim" }[];
  members: { userId: string; username: string }[];
}) {
  const today = todayInTokyo();
  const schemaV2 = useSchemaV2();
  // 答えていない人の読み方は日程ごとに違う (v1.93。12月は未回答・1月からは参加)。
  // 「出席」を答えられない DB (v1.49) では、いつも参加
  const defaultStatus = (date: string): AttendanceStatus | null =>
    !schemaV2 || attendsByDefault(date) ? "present" : null;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 押したマス。理由などを表の下に出す */
  const [picked, setPicked] = useState<{ userId: string; eventId: string } | null>(null);

  // 4日ずつ見せて、左右の矢印でめくる (Figma C3)。最初は今日以降の日程が出る頁
  const sorted = useMemo(
    () => [...events].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime)),
    [events],
  );
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE));
  const firstUpcoming = sorted.findIndex((e) => e.date >= today);
  const startPage = firstUpcoming < 0 ? pageCount - 1 : Math.floor(firstUpcoming / PAGE);
  const [page, setPage] = useState<number | null>(null);
  const current = Math.min(page ?? startPage, pageCount - 1);
  const visible = sorted.slice(current * PAGE, current * PAGE + PAGE);

  useEffect(() => {
    if (events.length === 0) {
      setRows([]);
      return;
    }
    let cancelled = false;
    const supabase = createClient();
    const regularIds = events.filter((e) => e.source !== "claim").map((e) => e.id);
    const claimIds = events.filter((e) => e.source === "claim").map((e) => e.id);
    const baseCols = schemaV2 ? "user_id, status, time_value, reason" : "user_id, status, time_value";

    Promise.all([
      regularIds.length > 0
        ? supabase
            .from("attendances")
            .select(`${baseCols}, number_event_id`)
            .in("number_event_id", regularIds)
        : Promise.resolve({ data: [], error: null }),
      claimIds.length > 0
        ? supabase
            .from("attendances")
            .select(`${baseCols}, claim_id`)
            .in("claim_id", claimIds)
        : Promise.resolve({ data: [], error: null }),
    ]).then(([regularRes, claimRes]) => {
      if (cancelled) return;
      if (regularRes.error) {
        setError(dbErrorMessage("出欠を取得できませんでした", regularRes.error));
        setRows([]);
        return;
      }
      if (claimRes.error && !isMissingRelation(claimRes.error)) {
        setError(dbErrorMessage("出欠を取得できませんでした", claimRes.error));
        setRows([]);
        return;
      }
      const regularRows = (regularRes.data ?? []) as unknown as Row[];
      const claimRows = claimRes.error ? [] : ((claimRes.data ?? []) as unknown as Row[]);
      setRows([...regularRows, ...claimRows]);
    });
    return () => {
      cancelled = true;
    };
  }, [events, schemaV2]);

  const byCell = useMemo(() => {
    const map = new Map<string, Row>();
    for (const r of rows ?? []) {
      const eventId = r.number_event_id ?? r.claim_id;
      if (eventId) map.set(`${r.user_id}|${eventId}`, r);
    }
    return map;
  }, [rows]);
  const pickedRow = picked ? byCell.get(`${picked.userId}|${picked.eventId}`) ?? null : null;
  const pickedMember = picked ? members.find((m) => m.userId === picked.userId) : null;
  const pickedEvent = picked ? events.find((e) => e.id === picked.eventId) : null;

  if (events.length === 0) {
    return <p className="px-4 text-[15px] text-[var(--muted)]">登録されている日程はありません</p>;
  }

  const first = visible[0]?.date;
  const last = visible[visible.length - 1]?.date;

  return (
    <section className="space-y-3">
      <ErrorMessage>{error}</ErrorMessage>

      {/* 頁の切り替え: ‹ 12/13 〜 12/24 › */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label="前の日程"
          disabled={current === 0}
          onClick={() => setPage(current - 1)}
          className="glass glass-press grid h-11 w-11 place-items-center rounded-full disabled:opacity-30"
        >
          <Chevron dir="left" />
        </button>
        <p className="text-[17px] font-semibold tabular-nums">
          {first ? `${shortDate(first)} 〜 ${shortDate(last!)}` : ""}
        </p>
        <button
          type="button"
          aria-label="次の日程"
          disabled={current >= pageCount - 1}
          onClick={() => setPage(current + 1)}
          className="glass glass-press grid h-11 w-11 place-items-center rounded-full disabled:opacity-30"
        >
          <Chevron dir="right" />
        </button>
      </div>

      {rows === null ? (
        <div className="h-48 animate-pulse rounded-[20px] bg-[var(--cell)]" aria-busy="true" />
      ) : (
        <div className="overflow-hidden rounded-[20px] bg-[var(--cell)]">
          <table className="w-full table-fixed border-separate border-spacing-0">
            <thead>
              <tr>
                <th className="w-[44%] px-4 py-2 text-left">
                  <span className="sr-only">メンバー</span>
                </th>
                {visible.map((e) => {
                  const wd = weekdayIndex(e.date);
                  return (
                    <th key={e.id} className="px-0.5 py-2 text-center font-normal tabular-nums">
                      <span
                        className={`block text-[12px] font-semibold ${
                          wd === 6 ? "text-[var(--info)]" : wd === 0 ? "text-[var(--danger-fg)]" : "text-[var(--muted)]"
                        }`}
                      >
                        {WEEKDAYS[wd]}
                      </span>
                      <span className="block text-[20px] font-bold leading-tight">{Number(e.date.slice(8, 10))}</span>
                      <span className="sr-only">
                        {formatDateLabel(e.date)} {e.startTime}
                        {e.source === "claim" ? " 申請" : ""}
                      </span>
                    </th>
                  );
                })}
                {Array.from({ length: PAGE - visible.length }, (_, k) => (
                  <th key={`pad-${k}`} aria-hidden />
                ))}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const member = splitMemberName(m.username);
                return (
                  <tr key={m.userId}>
                    <th scope="row" className="border-t border-[var(--separator)] py-2 pl-4 pr-1 text-left font-normal">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--tint-soft)] text-[14px] font-bold text-[var(--tint)]"
                        >
                          {member.name.slice(0, 1)}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-semibold">{member.name}</span>
                          {member.generation !== null ? (
                            <span className="block truncate text-[12px] text-[var(--muted)]">
                              {member.generation}
                              {member.genre}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </th>
                    {visible.map((e) => {
                      const row = byCell.get(`${m.userId}|${e.id}`);
                      const on = picked?.userId === m.userId && picked.eventId === e.id;
                      const status = row?.status ?? defaultStatus(e.date);
                      const label = `${m.username} ${formatDateLabel(e.date)} ${status ? ATTENDANCE_LABELS[status] : "未回答"}`;
                      return (
                        <td key={e.id} className="border-t border-[var(--separator)] p-0 text-center">
                          {row ? (
                            <button
                              type="button"
                              onClick={() => setPicked(on ? null : { userId: m.userId, eventId: e.id })}
                              aria-label={label}
                              aria-pressed={on}
                              className={`mx-auto grid rounded-full ${on ? "ring-2 ring-[var(--tint)] ring-offset-2 ring-offset-[var(--cell)]" : ""}`}
                            >
                              <StatusMark status={row.status} />
                            </button>
                          ) : (
                            <span className="mx-auto grid w-fit">
                              <StatusMark status={status} />
                              <span className="sr-only">{label}</span>
                            </span>
                          )}
                        </td>
                      );
                    })}
                    {Array.from({ length: PAGE - visible.length }, (_, k) => (
                      <td key={`pad-${k}`} aria-hidden className="border-t border-[var(--separator)]" />
                    ))}
                  </tr>
                );
              })}
              {/* 日程ごとの「出席」と「未回答」(v1.36。分けて出す)。最初から参加の日程は出席だけ */}
              <tr>
                <th className="border-t border-[var(--separator)] px-4 py-2.5 text-left text-[15px] font-semibold text-[var(--muted)]">
                  出席
                </th>
                {visible.map((e) => {
                  const fallback = defaultStatus(e.date);
                  const counts = countAttendance(
                    members.map((m) => ({ status: byCell.get(`${m.userId}|${e.id}`)?.status ?? fallback })),
                  );
                  return (
                    <td key={e.id} className="border-t border-[var(--separator)] py-2 text-center tabular-nums">
                      <RollingNumber value={counts.present} className="block text-[20px] font-bold leading-tight text-[var(--status-present-fg)]" />
                      {fallback === null ? (
                        <span className="block text-[11px] text-[var(--muted)]">未{counts.none}</span>
                      ) : null}
                    </td>
                  );
                })}
                {Array.from({ length: PAGE - visible.length }, (_, k) => (
                  <td key={`pad-${k}`} aria-hidden className="border-t border-[var(--separator)]" />
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* 凡例 */}
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[13px] text-[var(--muted)]">
        {(visible.some((e) => defaultStatus(e.date) === null)
          ? (["present", "late", "absent", null] as const)
          : (["present", "late", "absent"] as const)
        ).map((status) => (
          <li key={status ?? "none"} className="flex items-center gap-1.5">
            <StatusMark status={status} small />
            {status === null ? "未回答" : status === "late" ? "遅刻・早退" : ATTENDANCE_LABELS[status]}
          </li>
        ))}
      </ul>

      {pickedRow && pickedMember && pickedEvent ? (
        <p className="rounded-xl bg-[var(--cell)] px-3 py-2 text-[14px] [overflow-wrap:anywhere]" aria-live="polite">
          {pickedMember.username}・{formatDateLabel(pickedEvent.date)}:{" "}
          {ATTENDANCE_LABELS[pickedRow.status]}
          {pickedRow.time_value ? ` ${pickedRow.time_value.slice(0, 5)}` : ""}
          {pickedRow.reason ? `(${pickedRow.reason})` : ""}
        </p>
      ) : null}
    </section>
  );
}

const PAGE = 4;
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

function weekdayIndex(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function shortDate(date: string): string {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
}

/** 出欠の丸 (Figma C3): 出席は緑のチェック・遅刻早退は橙の時計・欠席は赤の×・未回答は点線の丸 */
function StatusMark({ status, small = false }: { status: AttendanceStatus | null; small?: boolean }) {
  const size = small ? 18 : 28;
  if (status === null) {
    return (
      <span
        aria-hidden
        className="block rounded-full border-[1.5px] border-dashed border-[var(--status-none-dot)]"
        style={{ width: size, height: size }}
      />
    );
  }
  const look =
    status === "present"
      ? { bg: "var(--status-present-bg)", fg: "var(--status-present-fg)", d: "M7 12.5l3.2 3.2L17 9" }
      : status === "absent"
        ? { bg: "var(--status-absent-bg)", fg: "var(--status-absent-fg)", d: "M8.5 8.5l7 7M15.5 8.5l-7 7" }
        : { bg: "var(--status-partial-bg)", fg: "var(--status-partial-fg)", d: "M12 8v4l2.5 1.5M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12z" };
  return (
    <span
      aria-hidden
      className="grid place-items-center rounded-full"
      style={{ width: size, height: size, backgroundColor: look.bg, color: look.fg }}
    >
      <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d={look.d} />
      </svg>
    </span>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={dir === "left" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}
