"use client";

import Link from "next/link";
import { useState } from "react";

import { GenerationPeriodsSection } from "@/components/GenerationPeriods";
import { ErrorMessage, GroupHeader, pillButtonClass } from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import { GENRES, GENRE_COLORS } from "@/lib/constants";
import { useRoomById } from "@/lib/rooms";
import type { AvailabilityLookup } from "@/lib/scheduling/availability";
import { SLOT_STATUS_LABELS, unassignedRanges } from "@/lib/slots";
import { WEEKDAY_LABELS, getWeekday, parseDate } from "@/lib/time";
import type { DateString } from "@/lib/types";

import { useMonthReservations } from "./useMonthReservations";

/**
 * Step3: 月一括公開 (SPEC.md §6.2 Step3。v1.67 で Figma D5 の形)
 *
 * 上に練習と空きの数・ジャンルごとのコマ数、その下に日ごとの公開する練習
 * (時刻・ジャンルの点・部屋・来られる人数)。押すボタンは画面の下に浮かせる。
 *
 * 公開そのものと全ユーザーへのお知らせは /api/slots/publish が行う。
 * ここは対象を見せて確認を取るだけ。
 *
 * 公開は**取り消せない操作ではない**が (Step2 で個別に戻せる)、
 * お知らせは配ってしまうと戻せないので、押す前に件数を必ず出す。
 *
 * 上に、その月にかかる対象期の期間を置く (v1.51)。公開の前に折衝が登録する。
 */
export function PublishStep({
  month,
  isAdmin = false,
  availability = null,
  audience = null,
  onPublished,
  onBack,
}: {
  month: DateString;
  /** 公開済みの公式練の対象期を変えられるのは3役だけ (v1.51) */
  isAdmin?: boolean;
  /** 希望の回答から数えた、そのコマに来られる人数 (v1.67) */
  availability?: AvailabilityLookup | null;
  /** 公開で予定が届く人数 (現役) */
  audience?: number | null;
  /** 公開したあと (手順のボタンの数を読み直す) */
  onPublished?: () => void;
  /** 割り振りに戻る */
  onBack?: () => void;
}) {
  const roomById = useRoomById();
  const { reservations, loading, error, reload, setError } =
    useMonthReservations(month);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const slots = reservations.flatMap((r) =>
    r.slots.map((slot) => ({ slot, reservation: r })),
  );
  const drafts = slots
    .filter(({ slot }) => !slot.published)
    .sort((a, b) =>
      `${a.reservation.date} ${a.slot.startTime}`.localeCompare(`${b.reservation.date} ${b.slot.startTime}`),
    );

  // 公開時に自動生成される「空き」コマ (SPEC §6.2 Step3 / v1.9.2)。
  // API 側と同じ unassignedRanges() で数え、押す前に件数を見せる
  const gaps = reservations.flatMap((r) => unassignedRanges(r, r.slots));
  const total = drafts.length + gaps.length;
  const practice = drafts.filter(({ slot }) => slot.status === "genre");
  const openCount = gaps.length + drafts.filter(({ slot }) => slot.status === "open").length;
  const who = audience ? `${audience}人` : "みんな";

  // ジャンルごとのコマ数 (多い順)
  const perGenre = GENRES.map((genre) => ({
    genre,
    count: practice.filter(({ slot }) => slot.genreId === genre.id).length,
  }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || a.genre.sortOrder - b.genre.sortOrder);
  const maxCount = Math.max(1, ...perGenre.map((row) => row.count));

  // 日ごとに分ける
  const days = new Map<DateString, typeof drafts>();
  for (const item of drafts) {
    const list = days.get(item.reservation.date) ?? [];
    list.push(item);
    days.set(item.reservation.date, list);
  }

  async function publish() {
    const lines = [`${drafts.length}件のコマを${who}の予定とカレンダーに入れます。`];
    if (gaps.length > 0) {
      lines.push(
        `あわせて、コマを割り当てていない時間帯 ${gaps.length}件を「空き」として出します(ジャンル練・ナンバー練の申請ができるようになります)。`,
      );
    }
    lines.push("OB以外の全員にお知らせが配られます。");
    if (!await confirmAction({ message: lines.join("\n\n"), confirmLabel: "公開する" })) return;

    setPending(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/slots/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month }),
      });
      const body = await res.json().catch(() => ({}));

      if (!res.ok && res.status !== 207) {
        setError(body.error ?? "公開に失敗しました。");
        return;
      }
      // 207 = 公開は済んだがお知らせで失敗。両方伝える
      if (body.error) setError(body.error);
      setResult(
        `${body.published}件をカレンダーに反映しました` +
          (body.filled ? ` (うち自動生成の空き ${body.filled}件)` : "") +
          (body.notified ? ` / ${body.notified}人にお知らせを配りました` : ""),
      );
      reload();
      onPublished?.();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-28">
      <h2 className="text-[34px] font-bold leading-tight">公開する</h2>
      <ErrorMessage>{error}</ErrorMessage>
      {result ? (
        <p role="status" className="rounded-[20px] bg-[var(--cell)] px-4 py-3 text-[15px]">
          {result}
        </p>
      ) : null}

      {loading ? (
        <div className="h-40 animate-pulse rounded-[20px] bg-[var(--cell)]" aria-busy="true" />
      ) : total === 0 ? (
        <div className="space-y-3">
          <p className="rounded-[20px] bg-[var(--cell)] px-4 py-8 text-center text-[15px] text-[var(--muted)]">
            {slots.length === 0 ? "この月のコマはありません" : "この月のコマはすべて公開しました"}
          </p>
          {/* 公開したあとの次の一歩を分けて出す (v1.68。外部レビュー) */}
          {slots.length > 0 ? (
            <div className="grid gap-2.5 sm:grid-cols-2">
              <Link
                href={`/?date=${encodeURIComponent(month)}`}
                className="flex h-[52px] items-center justify-center rounded-full bg-[var(--cell)] px-5 text-[16px] font-semibold text-[var(--tint)] active:opacity-70"
              >
                公開した予定を見る
              </Link>
              {onBack ? (
                <button
                  type="button"
                  onClick={onBack}
                  className="flex h-[52px] items-center justify-center rounded-full bg-[var(--cell)] px-5 text-[16px] text-[var(--tint)] active:opacity-70"
                >
                  割り振りに戻って直す
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5" aria-label="公開するコマ">
            {[
              { label: "練習", value: practice.length },
              { label: "空き", value: openCount },
            ].map((tile) => (
              <div key={tile.label} className="rounded-[20px] bg-[var(--cell)] px-4 py-3.5">
                <span className="block text-[28px] font-bold leading-none tabular-nums">{tile.value}</span>
                <span className="mt-1.5 block text-[13px] text-[var(--muted)]">{tile.label}</span>
              </div>
            ))}
          </div>

          {perGenre.length ? (
            <section className="rounded-[20px] bg-[var(--cell)] p-4">
              <h3 className="text-[13px] font-semibold text-[var(--muted)]">ジャンルごとのコマ数</h3>
              <ul className="mt-3 space-y-2.5">
                {perGenre.map(({ genre, count }) => (
                  <li key={genre.id} className="flex items-center gap-3 text-[15px]">
                    <span className="w-[84px] shrink-0 font-semibold">{genre.code}</span>
                    <span className="h-2.5 min-w-0 flex-1" aria-hidden>
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${(count / maxCount) * 100}%`,
                          backgroundColor: GENRE_COLORS[genre.code].bg,
                        }}
                      />
                    </span>
                    <span className="w-6 shrink-0 text-right font-semibold tabular-nums">{count}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <p className="px-4 text-[13px] text-[var(--muted)]">
            公開すると、{who}の予定とカレンダーに入り、通知が届きます。
            {gaps.length > 0 ? `割り振っていない${gaps.length}件は空きとして申請できるようになります。` : ""}
          </p>

          <section className="space-y-3">
            <h3 className="px-1 text-[20px] font-bold">公開する練習</h3>
            {[...days.entries()].map(([date, items]) => (
              <div key={date}>
                <GroupHeader>{formatDayHeading(date)}</GroupHeader>
                <ul className="overflow-hidden rounded-[20px] bg-[var(--cell)]">
                  {items.map(({ slot, reservation }, index) => {
                    const genre = GENRES.find((g) => g.id === slot.genreId);
                    const people =
                      genre && availability
                        ? availability(reservation.date, slot.startTime, slot.endTime, genre.id)
                        : null;
                    return (
                      <li key={slot.id} className="flex items-stretch gap-3 pl-4">
                        <span className="flex w-12 shrink-0 flex-col justify-center py-2.5 tabular-nums">
                          <span className="text-[15px] font-semibold leading-tight">{slot.startTime.slice(0, 5)}</span>
                          <span className="text-[12px] leading-tight text-[var(--muted)]">{slot.endTime.slice(0, 5)}</span>
                        </span>
                        <span
                          className={`flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pr-4 ${
                            index > 0 ? "border-t border-[var(--separator)]" : ""
                          }`}
                        >
                          <span
                            aria-hidden
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: genre ? GENRE_COLORS[genre.code].bg : "var(--muted)" }}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[16px]">
                              {genre?.code ?? SLOT_STATUS_LABELS[slot.status]}
                            </span>
                            <span className="block truncate text-[13px] text-[var(--muted)]">
                              {roomById.get(reservation.roomId)?.name}
                            </span>
                          </span>
                          {people ? (
                            <span
                              className={`shrink-0 text-[15px] tabular-nums ${
                                people.ok < FEW_PEOPLE ? "font-semibold text-[var(--danger-fg)]" : "text-[var(--muted)]"
                              }`}
                            >
                              {people.ok}人
                              <span className="sr-only">が来られます</span>
                            </span>
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>

          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="flex h-[52px] w-full items-center gap-2 rounded-full bg-[var(--cell)] px-5 text-[16px] text-[var(--tint)] active:opacity-70"
            >
              <svg viewBox="0 0 8 14" width="7" height="12" aria-hidden>
                <path d="M6.5 1.5L1.5 7l5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              割り振りに戻って直す
            </button>
          ) : null}

          <GenerationPeriodsSection key={month} month={month} isAdmin={isAdmin} />

          <div className="fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
            <div className="mx-auto max-w-2xl">
              <button type="button" disabled={pending} onClick={publish} className={`${pillButtonClass} gap-2 shadow-lg`}>
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M21 3L10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z" />
                </svg>
                {pending ? "公開しています…" : `${who}に公開する`}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** 来られる人がこれより少ないコマは赤で目立たせる */
const FEW_PEOPLE = 5;

/** 「12月13日(土)」 */
function formatDayHeading(date: DateString): string {
  const { month, day } = parseDate(date);
  return `${month}月${day}日(${WEEKDAY_LABELS[getWeekday(date)]})`;
}
