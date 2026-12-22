"use client";

import { useEffect } from "react";

import { ReservationSheetButton } from "@/components/ReservationSheetButton";
import { mediumButtonClass } from "@/components/ui";
import { useCanWrite } from "@/lib/role";
import { useRoomById } from "@/lib/rooms";
import { formatDateLabel, formatTimeRange } from "@/lib/time";
import type { DateString } from "@/lib/types";

/**
 * 空きコマを押したときの窓 (SPEC.md §6.1 / v1.77)
 *
 * 部屋の表の空きコマ (v1.73) と同じく、一覧の「空き」と「今日空いている部屋」でも
 * まずこの窓を開き、**施設の予約表のボタンを一番上**に出す。以前はこの2か所は押すとすぐ申請シートが開き、
 * 予約表を見るだけでも申請の窓を通る必要があった
 * (Haru「空きコマの予約表を確認したいときにいちいち申請を押さないといけない…その空きコマを押した瞬間に、
 * そこに対応している予約表がポップアップとして見れるボタンを表示するようにしてほしい」)。
 */
export function FreeSlotMenu({
  date,
  roomId,
  startTime,
  endTime,
  onClaim,
  onClose,
}: {
  date: DateString;
  roomId: number;
  startTime: string;
  endTime: string;
  /** 用途を選んだ状態で申請シートを開く */
  onClaim: (usageType: "genre" | "number") => void;
  onClose: () => void;
}) {
  const roomById = useRoomById();
  const room = roomById.get(roomId);
  // 閲覧のみ (v1.30) は申請しない。予約表は見られる
  const canWrite = useCanWrite();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      data-no-swipe
      className="backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center"
    >
      <button
        type="button"
        aria-label="閉じる"
        className="absolute inset-0 h-full w-full cursor-default"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="空きコマ"
        className="sheet-in safe-bottom relative z-10 w-full max-w-sm rounded-t-2xl bg-[var(--background)] p-5 sm:rounded-2xl"
      >
        <h3 className="text-lg font-bold">空き</h3>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex gap-3">
            <dt className="w-16 shrink-0 text-[var(--muted)]">日時</dt>
            <dd>
              {formatDateLabel(date)} {formatTimeRange(startTime, endTime)}
            </dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-16 shrink-0 text-[var(--muted)]">場所</dt>
            <dd>{room?.name ?? "-"}</dd>
          </div>
        </dl>

        {/* 職員に見せる施設の予約表を一番上に (部屋の表の窓と同じ並び) */}
        {room ? <ReservationSheetButton date={date} sections={[room.section]} /> : null}

        <div className="mt-5 space-y-2">
          {canWrite
            ? (
                [
                  { usageType: "genre", label: "ジャンル練を申請する" },
                  { usageType: "number", label: "ナンバー練を申請する" },
                ] as const
              ).map(({ usageType, label }) => (
                <button
                  key={usageType}
                  type="button"
                  onClick={() => onClaim(usageType)}
                  className="w-full rounded-lg bg-[var(--primary)] py-3 text-sm font-bold text-[var(--primary-fg)]"
                >
                  {label}
                </button>
              ))
            : null}
          <button type="button" onClick={onClose} className={`${mediumButtonClass} w-full`}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
