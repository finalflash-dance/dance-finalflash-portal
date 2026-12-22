"use client";

import { CenterCard, centerCardChoiceClass } from "@/components/CenterCard";
import { ReservationSheetButton } from "@/components/ReservationSheetButton";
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
 *
 * v1.81 から画面の中央の窓にし、予約表のボタンを大きく、申請の2つは小さく横に並べる。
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

  return (
    <CenterCard title="空き" label="空きコマ" onClose={onClose}>
      <dl className="mt-3 space-y-1.5 text-[15px]">
        <div className="flex gap-3">
          <dt className="w-12 shrink-0 text-[var(--muted)]">日時</dt>
          <dd>
            {formatDateLabel(date)} {formatTimeRange(startTime, endTime)}
          </dd>
        </div>
        <div className="flex gap-3">
          <dt className="w-12 shrink-0 text-[var(--muted)]">場所</dt>
          <dd>{room?.name ?? "-"}</dd>
        </div>
      </dl>

      {/* 職員に見せる施設の予約表を大きく一番上に (v1.81)。申請は下に小さく同じ大きさで並べる */}
      {room ? <ReservationSheetButton date={date} sections={[room.section]} prominent /> : null}

      {canWrite ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {(
            [
              { usageType: "genre", label: "ジャンル練を申請" },
              { usageType: "number", label: "ナンバー練を申請" },
            ] as const
          ).map(({ usageType, label }) => (
            <button
              key={usageType}
              type="button"
              onClick={() => onClaim(usageType)}
              className={centerCardChoiceClass}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </CenterCard>
  );
}
