"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { GroupHeader } from "@/components/ui";
import { dbErrorMessage } from "@/lib/error-message";
import { keyDate } from "@/lib/key-time";
import { REFRESH_EVENT } from "@/lib/refresh-signal";
import { useRoomById, useRooms } from "@/lib/rooms";
import { isMissingRelation } from "@/lib/schema-errors";
import { createClient } from "@/lib/supabase/client";
import { formatAsTokyoDateTime, formatAsTokyoTime, formatDateLabel } from "@/lib/time";

const PAGE_SIZE = 10;
type Kind = "room" | "club-key";

interface HistoryRow {
  id: string | number;
  created_at?: string;
  taken_at?: string;
  room_id?: number;
  is_unlocked?: boolean | null;
  body?: string | null;
  username?: string | null;
  profiles?: { username: string } | null;
}

interface HistoryItem {
  id: string;
  at: string;
  who: string;
  roomId?: number;
  unlocked?: boolean | null;
  body?: string | null;
}

async function readHistory(kind: Kind, roomId: number | null, before: HistoryItem | null, signal: AbortSignal) {
  const supabase = createClient();

  function read(table: string, columns: string, timeColumn: string) {
    let query = supabase.from(table).select(columns);
    if (roomId !== null) query = query.eq("room_id", roomId);
    if (before) {
      query = query.or(`${timeColumn}.lt.${before.at},and(${timeColumn}.eq.${before.at},id.lt.${before.id})`);
    }
    return query
      .order(timeColumn, { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE_SIZE + 1)
      .abortSignal(signal);
  }

  const result = kind === "club-key"
    ? await read("club_key_holders", "id, taken_at, profiles(username)", "taken_at")
    : await read("room_key_history", "id, room_id, is_unlocked, created_at, username, body", "created_at");
  // 0035 適用前も開閉記録は読める。0031 適用前は開閉履歴がない。
  if (kind === "room" && isMissingRelation(result.error)) {
    const legacy = await read("room_status_logs", "id, room_id, is_unlocked, created_at, profiles(username)", "created_at");
    return { data: legacy.data, error: isMissingRelation(legacy.error) ? null : legacy.error };
  }
  return result;
}

export function KeysHistory({ kind, revision }: { kind: Kind; revision: number }) {
  const rooms = useRooms();
  const [roomId, setRoomId] = useState<number | null>(null);
  return (
    <section>
      {kind === "room" ? (
        // 部屋の絞り込みは見出しの右のプルダウン1つ (v1.84。前は部屋の数だけボタンが横に並んでいた)
        // 幅は選んだ部屋の名前に合わせる。select のままだと一番長い名前の幅になるので、上に透明で重ねる
        <div className="flex items-end justify-between gap-3 pb-2">
          <div className="shrink-0"><GroupHeader>これまでの記録</GroupHeader></div>
          <div className="relative flex h-9 min-w-0 items-center gap-1.5 rounded-full bg-[var(--fill)] pl-4 pr-3 text-[15px] font-medium text-[var(--tint)] focus-within:ring-2 focus-within:ring-[var(--tint)]">
            <span aria-hidden className="truncate">
              {rooms.find((room) => room.id === roomId)?.name ?? "すべての部屋"}
            </span>
            <svg aria-hidden viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
              <path d="M6 9l6 6 6-6" />
            </svg>
            <select
              aria-label="部屋で絞り込む"
              value={roomId ?? ""}
              onChange={(event) => setRoomId(event.target.value ? Number(event.target.value) : null)}
              className="absolute inset-0 h-full w-full cursor-pointer appearance-none text-[16px] opacity-0"
            >
              <option value="">すべての部屋</option>
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>{room.name}</option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        <GroupHeader>これまでの記録</GroupHeader>
      )}
      <HistoryTimeline key={roomId ?? "all"} kind={kind} roomId={roomId} revision={revision} />
    </section>
  );
}

function HistoryTimeline({ kind, roomId, revision }: { kind: Kind; roomId: number | null; revision: number }) {
  const roomById = useRoomById();
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async (before: HistoryItem | null) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);

    const result = await readHistory(kind, roomId, before, controller.signal);
    if (controller.signal.aborted) return;
    setLoading(false);
    if (result.error) {
      setError(dbErrorMessage("記録を読めませんでした", result.error));
      return;
    }

    const rows = (result.data ?? []) as unknown as HistoryRow[];
    const page = rows.slice(0, PAGE_SIZE).map((row) => ({
      id: String(row.id),
      at: (row.created_at ?? row.taken_at)!,
      who: row.username ?? row.profiles?.username ?? "(退会したユーザー)",
      roomId: row.room_id,
      unlocked: row.is_unlocked,
      body: row.body,
    }));
    setItems((old) => before ? [...old, ...page] : page);
    setMore(rows.length > PAGE_SIZE);
  }, [kind, roomId]);

  useEffect(() => {
    const refresh = () => void load(null);
    refresh();
    window.addEventListener(REFRESH_EVENT, refresh);
    return () => {
      window.removeEventListener(REFRESH_EVENT, refresh);
      request.current?.abort();
    };
  }, [load, revision]);

  // 部室の鍵は1つのカードに「だれが・だれから・いつ」を並べる (v1.65 / Figma B5)
  if (kind === "club-key") {
    return (
      <>
        {error ? <p role="alert" className="pb-2 text-[13px] text-[var(--danger-fg)]">{error}</p> : null}
        <div className="overflow-hidden rounded-2xl bg-[var(--cell)]">
          {items.length === 0 && !error ? (
            <p className="px-4 py-3 text-[15px] text-[var(--muted)]">
              {loading ? "読み込み中…" : "記録はまだありません"}
            </p>
          ) : null}
          <ol aria-label="鍵の受け渡し記録">
            {items.map((item, index) => {
              const from = items[index + 1]?.who;
              return (
                <li key={item.id} className="rise-in flex items-center gap-3 pl-4">
                  <Initial name={item.who} />
                  <span className={`flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pr-4 ${index > 0 ? "border-t border-[var(--separator)]" : ""}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px]">{item.who}</span>
                      {from ? (
                        <span className="block truncate text-[13px] text-[var(--muted)]">{from}から</span>
                      ) : null}
                    </span>
                    <time dateTime={item.at} className="shrink-0 text-[14px] tabular-nums text-[var(--muted)]">
                      {formatAsTokyoDateTime(item.at)}
                    </time>
                  </span>
                </li>
              );
            })}
          </ol>
          {more || error ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void load(error ? null : (items.at(-1) ?? null))}
              className="h-11 w-full border-t border-[var(--separator)] px-4 text-left text-[15px] text-[var(--tint)] disabled:opacity-40"
            >
              {error ? "再読み込み" : "もっと見る"}
            </button>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <>
      {error ? <p role="alert" className="pb-2 text-[13px] text-[var(--danger-fg)]">{error}</p> : null}
      {items.length === 0 && !error ? (
        <p className="rounded-xl bg-[var(--cell)] px-4 py-3 text-[15px] text-[var(--muted)]">
          {loading ? "読み込み中…" : "記録はまだありません"}
        </p>
      ) : null}
      <ol aria-label={kind === "room" ? "開閉と連絡の記録" : "鍵の受け渡し記録"} className="space-y-2">
        {items.map((item, index) => {
          const newer = items[index - 1];
          const date = keyDate(item.at);
          const newDay = !newer || keyDate(newer.at) !== date;
          const room = item.roomId === undefined ? undefined : roomById.get(item.roomId);
          return (
            <li key={item.id}>
              {newDay ? <p className="mb-2 mt-4 text-[13px] font-semibold text-[var(--muted)]">{formatDateLabel(date)}</p> : null}
              <div className="flex items-start gap-3">
                <time dateTime={item.at} className="w-11 shrink-0 pt-3 text-[13px] tabular-nums text-[var(--muted)]">
                  {formatAsTokyoTime(item.at)}
                </time>
                <div className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl bg-[var(--cell)] px-4 py-2.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                      {kind === "room" ? (
                        <>
                          <span className={`rounded-full px-2 py-0.5 font-semibold ${item.unlocked ? "bg-[var(--success-bg)] text-[var(--success-fg)]" : "bg-[var(--fill)] text-[var(--muted)]"}`}>
                            {item.body != null ? "連絡" : item.unlocked ? "開錠" : "施錠"}
                          </span>
                          <span className="break-words font-medium text-[var(--muted)]">{room?.name ?? "練習場所"}</span>
                        </>
                      ) : null}
                      <span className="break-all text-[15px] font-semibold">{item.who}</span>
                    </div>
                    {item.body != null ? <p className="whitespace-pre-wrap break-words text-[14px]">{item.body}</p> : null}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {more || error ? (
        <button
          type="button"
          disabled={loading}
          onClick={() => void load(error ? null : (items.at(-1) ?? null))}
          className="mt-2 h-11 w-full rounded-xl text-[15px] font-semibold text-[var(--tint)] disabled:opacity-40"
        >
          {error ? "再読み込み" : "さらに10件"}
        </button>
      ) : null}
    </>
  );
}

/** 名前の頭文字の丸 (部室の鍵の記録。v1.65) */
export function Initial({ name, strong = false }: { name: string; strong?: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[14px] font-semibold ${
        strong ? "bg-[color-mix(in_srgb,var(--tint)_14%,transparent)] text-[var(--tint)]" : "bg-[var(--fill)] text-[var(--muted)]"
      }`}
    >
      {Array.from(name)[0] ?? "?"}
    </span>
  );
}
