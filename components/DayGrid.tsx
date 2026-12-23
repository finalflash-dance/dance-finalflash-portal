"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ClaimSheet } from "@/components/ClaimSheet";
import { CenterCard, centerCardChoiceClass } from "@/components/CenterCard";
import { ReservationSheetButton } from "@/components/ReservationSheetButton";
import { confirmAction } from "@/lib/confirm";
import {
  CIRCLE_EVENT_COLOR,
  GENRE_BY_ID,
  GENRE_COLORS,
  SLOT_CLAIMED_COLOR,
  SLOT_OPEN_COLOR,
  SLOT_UNAVAILABLE_COLOR,
  type GenreCode,
} from "@/lib/constants";
import {
  claimChoices,
  claimDisplayLabel,
  claimVisibleNote,
  isEventClaim,
  isListedFree,
  splitOpenSlot,
  type ClaimChoice,
  type ClaimGenreOption,
  type ClaimInfo,
  type ClaimNumberOption,
  type OpenSegment,
} from "@/lib/claims";
import { dbErrorMessage } from "@/lib/error-message";
import { eventBlockStyle } from "@/lib/event-style";
import { numberColor } from "@/lib/numbers";
import { useCanClaimForEvent, useCanWrite } from "@/lib/role";
import { useRoomById, useRoomSections } from "@/lib/rooms";
import { createClient } from "@/lib/supabase/client";
import {
  DAY_END_TIME,
  DAY_START_TIME,
  TIMELINE_STEP_MINUTES,
  formatDateLabel,
  formatTimeRange,
  fromMinutes,
  toMinutes,
} from "@/lib/time";
import { showToast } from "@/lib/toast";
import type { DateString, SlotStatus } from "@/lib/types";

/**
 * 日別詳細ビュー (SPEC.md §6.1)
 *
 * - **列=練習場所 / 行=時間** のグリッド (Excel表の1日分に相当)
 * - 列は rooms を section ごとにグループ化した固定順 (§4.2)。
 *   その日 slot が1件も無い部屋列は非表示にして幅を節約する
 * - 行は 09:00〜22:00 の時間軸 (30分刻みの目盛)
 * - **空きコマ (status='open') は枠内をさらに分割**して描く:
 *   申請済の時間帯は用途ラベル・色ブロック、残りは「空き」ブロック
 * - **スマホの幅に収める** (v1.31.10)。列は画面の幅を部屋の数で割り、
 *   縦はその日の予定がある時間帯だけを 1時間 34px で描く。
 *   部屋が多くて1列が MIN_COLUMN_WIDTH を切るときだけ横スクロールにする
 */

export interface DayBlock {
  id: string;
  roomId: number;
  startTime: string;
  endTime: string;
  status: SlotStatus;
  genreCode: string | null;
  targetGenerations: number[] | null;
  note: string | null;
  /** status='open' のときのみ意味を持つ */
  claims: ClaimInfo[];
}

/** 1列の最小幅。これより狭くなる部屋数のときだけ横スクロールにする */
const MIN_COLUMN_WIDTH = 46;
/**
 * 時刻の列。v1.68 で 34px → 48px。時刻がカードの端ぎりぎりに出ていた (Haru「余裕を持たせよう」)
 */
const TIME_COLUMN_WIDTH = 48;
/** 1時間 44px (v1.68。34px では名前と時刻の2行で70分のコマが切れていた) */
const PX_PER_MINUTE = 44 / 60;
/**
 * これより低いブロックは時刻の行を省く (label だけにする)。
 * 60分のコマ (44px) なら、細い列 (名前1行 + 時刻2行 = 41px) でも広い列 (名前 + 時刻1行) でも入る (v1.86)
 */
const COMPACT_BLOCK_HEIGHT = 43;
/**
 * 広い列で長さ (「(70分)」) を時刻の下の行に足すのは、これより高く、3行目 (申請した人・メモ) が無いブロックだけ。
 * 70分のコマ (51px) に4行目まで詰めると、名前の行が押しつぶされて読めなくなっていた (v1.86)
 */
const DURATION_BLOCK_HEIGHT = 64;
/** これより高いブロックは3行目 (申請した人・メモ) を出す */
const DETAIL_BLOCK_HEIGHT = 64;
/** これより低いブロックは文字を出さず色だけにする (v1.51.2) */
const LABEL_MIN_HEIGHT = 16;

/** グリッド上に描く1ブロック。slot そのものか、空きコマを分割した区間 */
export type Drawable = {
  key: string;
  roomId: number;
  startTime: string;
  endTime: string;
  label: string;
  /**
   * 細い列 (部屋が多い日) に出す短い名前 (v1.83)。公式練はジャンル名だけ (対象期は外す)。
   * 細い列では時刻をやめてこれだけを大きめに出す。時刻は左の目盛りで読める
   */
  shortLabel: string;
  color: { bg: string; fg: string };
  slot: DayBlock;
  segment: OpenSegment | null;
};

export function DayGrid({
  date,
  blocks,
  currentUserId,
  myGenres,
  myNumbers,
  onOpenGenre,
  onOpenClaim,
  onOpenFree,
  hideEmpty = false,
}: {
  date: DateString;
  blocks: DayBlock[];
  /** 部屋の予約が無い日に「練習予定はありません」を出さない。表の上にほかの予定を出しているとき (v1.88) */
  hideEmpty?: boolean;
  currentUserId: string;
  myGenres?: ClaimGenreOption[];
  myNumbers?: ClaimNumberOption[];
  /**
   * 公式練を押したとき (v1.51.2)。渡すと、他の表示と同じ出欠の窓を呼び出し側で開く。
   * 渡さないときは今までどおりこの部品の詳細の窓
   */
  onOpenGenre?: (slot: DayBlock) => void;
  /** 空き申請(参加対象のジャンル練/ナンバー練)を押したときに出欠管理窓を開く (v1.58) */
  onOpenClaim?: (slot: DayBlock, claim: ClaimInfo) => void;
  /** 空きを押したとき。渡すと、この部品の窓を出さずに呼び出し側に任せる (ナンバーの空き時間。§6.3) */
  onOpenFree?: (slot: DayBlock, range: { startTime: string; endTime: string }) => void;
}) {
  const [selected, setSelected] = useState<Drawable | null>(null);
  const [claiming, setClaiming] = useState<{
    slot: DayBlock;
    range: { startTime: string; endTime: string };
    usageType: ClaimChoice;
  } | null>(null);

  // 短い空き (練習の合間など) は描かない (v1.91)。描くものが無い部屋と時間は、表の列と縦の範囲にも入れない
  const drawables = blocks
    .flatMap(toDrawables)
    .filter((d) => d.segment?.kind !== "free" || isListedFree(d));

  const sections = useRoomSections();
  // 縦はその日の予定がある時間帯だけ (1時間単位に丸め、09:00〜22:00 の中で)
  const dayStart = Math.max(
    toMinutes(DAY_START_TIME),
    Math.floor(Math.min(...drawables.map((d) => toMinutes(d.startTime)), Infinity) / 60) * 60,
  );
  const dayEnd = Math.min(
    toMinutes(DAY_END_TIME),
    Math.ceil(Math.max(...drawables.map((d) => toMinutes(d.endTime)), -Infinity) / 60) * 60,
  );
  const totalHeight = (dayEnd - dayStart) * PX_PER_MINUTE;

  // その日に描くコマがある部屋だけを §4.2 の順で、section ごとにまとめる
  const usedRoomIds = new Set(drawables.map((d) => d.roomId));
  const groups = sections
    .map((group) => ({
      section: group.section,
      rooms: group.rooms.filter((r) => usedRoomIds.has(r.id)),
    }))
    .filter((g) => g.rooms.length > 0);
  const flatRooms = groups.flatMap((g) => g.rooms);

  const ticks: number[] = [];
  for (let m = dayStart; m <= dayEnd; m += TIMELINE_STEP_MINUTES) ticks.push(m);

  if (flatRooms.length === 0) {
    if (hideEmpty) return null;
    return (
      <p className="rounded-2xl bg-[var(--cell)] px-4 py-8 text-center text-[15px] text-[var(--muted)]">
        {formatDateLabel(date)} の練習予定はありません
      </p>
    );
  }

  return (
    <>
      {/*
       * h-scroll: iOS の既定はオーバーレイ式で右に続きがあると気付けないため常時表示にする。
       * overflow-y-hidden を明示するのが重要 — CSS は overflow-x だけを auto に
       * すると overflow-y の visible を auto に計算しなおすため、9:00〜22:00 が
       * すべて収まっているのに数pxだけ縦スクロールできる状態になっていた。
       * 高さは中身なりで、外から制限していないので隠れる部分は無い。
       */}
      {/*
       * 見た目は時間表 (DayTimeline) とそろえる (v1.51.2)。枠線で囲んだ表をやめ、
       * 部屋の名前は線で区切らずに並べ、時刻は目盛の線の左に小さく置く
       */}
      <div className="h-scroll overflow-x-auto overflow-y-hidden rounded-2xl bg-[var(--cell)]">
        <div
          className="pb-3"
          style={{ width: `max(100%, ${TIME_COLUMN_WIDTH + flatRooms.length * MIN_COLUMN_WIDTH}px)` }}
        >
          {/* 建物と部屋の名前 */}
          <div className="flex pt-2.5">
            <div
              className="sticky left-0 z-20 shrink-0 bg-[var(--cell)]"
              style={{ width: TIME_COLUMN_WIDTH }}
            />
            {groups.map((group) => (
              <div key={group.section} className="min-w-0 px-0.5" style={{ flex: group.rooms.length }}>
                {/* 建物は小さく、その下に細い線で部屋をまとめる */}
                <div className="truncate border-b border-[var(--separator)] pb-1 text-center text-[11px] font-medium text-[var(--muted)]">
                  {group.section}
                </div>
                <div className="flex">
                  {group.rooms.map((room) => (
                    <div
                      key={room.id}
                      className="min-w-0 flex-1 px-px pb-1.5 pt-1 text-center text-[10px] font-semibold leading-tight [overflow-wrap:anywhere] [word-break:keep-all]"
                    >
                      {shortRoomName(room.name)}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* 本体 (上下に余白を置き、端の時刻が切れないように) */}
          <div className="flex pt-2" style={{ height: totalHeight + 8 }}>
            {/* 時間軸 (sticky) */}
            <div
              className="sticky left-0 z-20 relative shrink-0 bg-[var(--cell)]"
              style={{ width: TIME_COLUMN_WIDTH }}
            >
              {ticks.map((minute) =>
                minute % 60 === 0 ? (
                  <div
                    key={minute}
                    className="absolute right-2.5 -translate-y-1/2 text-[11px] text-[var(--muted)] tabular-nums"
                    style={{ top: (minute - dayStart) * PX_PER_MINUTE }}
                  >
                    {fromMinutes(minute)}
                  </div>
                ) : null,
              )}
            </div>

            {flatRooms.map((room) => (
              <div key={room.id} className="relative min-w-0 flex-1">
                {/* 目盛線 (1時間ごと。細く) */}
                {ticks
                  .filter((minute) => minute % 60 === 0)
                  .map((minute) => (
                    <div
                      key={minute}
                      className="absolute inset-x-0 border-t border-[var(--separator)]"
                      style={{ top: (minute - dayStart) * PX_PER_MINUTE }}
                    />
                  ))}

                {drawables
                  .filter((d) => d.roomId === room.id)
                  .map((drawable) => (
                    <GridBlock
                      key={drawable.key}
                      drawable={drawable}
                      dayStart={dayStart}
                      dayEnd={dayEnd}
                      onSelect={(target) => {
                        if (target.slot.status === "genre" && onOpenGenre) {
                          onOpenGenre(target.slot);
                          return;
                        }
                        if (target.segment?.kind === "free" && onOpenFree) {
                          onOpenFree(target.slot, {
                            startTime: target.startTime,
                            endTime: target.endTime,
                          });
                          return;
                        }
                        if (target.segment?.kind === "claimed" && onOpenClaim) {
                          const c = target.segment.claim;
                          const canAttend =
                            c.isParticipant ||
                            (c.usageType === "genre" && c.genreId != null) ||
                            (c.usageType === "number" && !c.numberMasked && c.numberId != null);
                          if (canAttend) {
                            onOpenClaim(target.slot, c);
                            return;
                          }
                        }
                        setSelected(target);
                      }}
                    />
                  ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {selected ? (
        <DetailModal
          drawable={selected}
          date={date}
          currentUserId={currentUserId}
          onClose={() => setSelected(null)}
          onClaim={(slot, range, usageType) => {
            setSelected(null);
            setClaiming({ slot, range, usageType });
          }}
        />
      ) : null}

      {claiming ? (
        <ClaimSheet
          date={date}
          slot={claiming.slot}
          initialRange={claiming.range}
          initialUsageType={claiming.usageType}
          roomBlocks={blocks.filter((b) => b.roomId === claiming.slot.roomId)}
          currentUserId={currentUserId}
          myGenres={myGenres}
          myNumbers={myNumbers}
          onClose={() => setClaiming(null)}
        />
      ) : null}
    </>
  );
}

/**
 * slot を描画単位に展開する。
 * 空きコマだけは splitOpenSlot() で「申請済み」「空き」に割る (SPEC §6.1)。
 */
export function toDrawables(slot: DayBlock): Drawable[] {
  if (slot.status !== "open") {
    return [
      {
        key: slot.id,
        roomId: slot.roomId,
        startTime: slot.startTime,
        endTime: slot.endTime,
        label: slotLabel(slot),
        shortLabel: slot.status === "unavailable" ? "×" : (slot.genreCode ?? "?"),
        color: slotColor(slot),
        slot,
        segment: null,
      },
    ];
  }

  return splitOpenSlot(slot, slot.claims).map((segment, index) => ({
    key: `${slot.id}-${index}`,
    roomId: slot.roomId,
    startTime: segment.startTime,
    endTime: segment.endTime,
    label: openSegmentLabel(segment),
    shortLabel: openSegmentLabel(segment),
    color: segment.kind === "claimed" ? claimColor(segment.claim) : SLOT_OPEN_COLOR,
    slot,
    segment,
  }));
}

function openSegmentLabel(segment: OpenSegment): string {
  if (segment.kind !== "claimed") return "空き";
  return segment.claim.usageType && segment.claim.usageType !== "legacy"
    ? claimDisplayLabel(segment.claim)
    : segment.claim.username;
}

function claimColor(claim: ClaimInfo): { bg: string; fg: string } {
  if (claim.usageType === "genre") {
    const code =
      claim.genreCode ??
      (claim.genreId != null ? GENRE_BY_ID.get(claim.genreId)?.code : null);
    if (code && code in GENRE_COLORS) {
      return GENRE_COLORS[code as GenreCode];
    }
  }
  if (claim.usageType === "number" && !claim.numberMasked && claim.numberId) {
    return numberColor(claim.numberId);
  }
  if (isEventClaim(claim.usageType)) return CIRCLE_EVENT_COLOR;
  return SLOT_CLAIMED_COLOR;
}

function GridBlock({
  drawable,
  dayStart,
  dayEnd,
  onSelect,
}: {
  drawable: Drawable;
  dayStart: number;
  dayEnd: number;
  onSelect: (drawable: Drawable) => void;
}) {
  // 表示範囲 (09:00〜22:00) の外にはみ出す slot は端で切って描く
  const start = Math.max(toMinutes(drawable.startTime), dayStart);
  const end = Math.min(toMinutes(drawable.endTime), dayEnd);
  if (end <= start) return null;

  const height = (end - start) * PX_PER_MINUTE;
  // 短いコマで2行を描くと両方とも切れて読めなくなる。
  // 名前のほうが情報量が多いので、入らないときは時刻を落とす
  const compact = height < COMPACT_BLOCK_HEIGHT;
  const minutes = toMinutes(drawable.endTime) - toMinutes(drawable.startTime);
  const detail = height >= DETAIL_BLOCK_HEIGHT ? blockDetail(drawable) : null;
  const showDuration = height >= DURATION_BLOCK_HEIGHT && !detail;

  /*
   * 中身の並べ方 (v1.68。Haru「コマのスカスカを変えよう」)。
   * 列が広いときは名前を大きく、時刻を1行 (長さ付き) にし、高いコマには申請した人やメモを足す。
   * 列が細いとき (部屋が多い日) は今までどおり開始と終了を2行に分ける。
   * 幅はコンテナクエリ (@container) で見る
   */
  return (
    <button
      type="button"
      onClick={() => onSelect(drawable)}
      title={`${drawable.label} ${formatTimeRange(drawable.startTime, drawable.endTime)}`}
      aria-label={`${drawable.label} ${formatTimeRange(drawable.startTime, drawable.endTime)}${detail ? ` ${detail}` : ""}`}
      className="@container absolute inset-x-[2px] flex flex-col justify-start gap-px overflow-hidden rounded-[8px] px-1.5 py-[3px] text-left text-[10px] leading-tight @min-[104px]:px-2.5 @min-[104px]:py-1"
      style={{
        top: (start - dayStart) * PX_PER_MINUTE + 1,
        height: height - 2,
        // 色を混ぜた地に濃い文字 (v1.51.2)。線は付けない (v1.68)。
        // 空きは専用の灰色 (v1.83)。うすく混ぜると白い地とほとんど同じ色になり、
        // 空きのコマが背景に溶けて見えなかった (Haru「灰色で背景と同化してみにくい」)
        ...(drawable.segment?.kind === "free"
          ? { backgroundColor: "var(--slot-free-bg)", color: "var(--slot-open-fg)" }
          : eventBlockStyle(drawable.color.bg)),
      }}
    >
      {height >= LABEL_MIN_HEIGHT ? (
        <>
          {/* 細い列 (部屋が多い日): 短い名前を1行で (v1.83)。下に開始と終了の時刻を2行で出す (v1.86) */}
          {/* shrink-0: 高さが足りないときに名前の行が縮んで上下が切れるのを防ぐ。切れるなら下の行から */}
          <span className="block shrink-0 truncate text-[11px] font-bold leading-[12px] tracking-tight @min-[104px]:hidden">
            {drawable.shortLabel}
          </span>
          <span className="hidden shrink-0 truncate text-[14px] font-bold leading-[16px] @min-[104px]:block">
            {drawable.label}
          </span>
        </>
      ) : null}
      {/* 開始と終了の時刻は列の幅によらず出す。隠すのは、2行が入らないほど短いコマだけ (v1.86。
          Haru「開始時間と終了時間だけは見えるようにしたいね。よほど短くなければ潰れないように。
          短くて潰れるくらいなら隠そう」)。60分のコマなら細い列でも入る */}
      {compact ? null : (
        <span className="block shrink-0 text-[10px] leading-[11px] tabular-nums opacity-80 @min-[104px]:whitespace-nowrap @min-[104px]:text-[12px] @min-[104px]:leading-[16px]">
          {drawable.startTime}
          {/* 細い列は2行、広い列は1行。長さは高さに余裕があるときだけ次の行に足す */}
          <span className="block @min-[104px]:inline">〜{drawable.endTime}</span>
          {showDuration ? (
            <span className="hidden @min-[104px]:block">({minutesLabel(minutes)})</span>
          ) : null}
        </span>
      )}
      {detail ? (
        <span className="mt-0.5 hidden min-h-0 truncate text-[12px] @min-[104px]:block">{detail}</span>
      ) : null}
    </button>
  );
}

/** 3行目に出すもの。申請した人とメモ、公式練のメモ */
function blockDetail(drawable: Drawable): string | null {
  const segment = drawable.segment;
  if (segment?.kind === "claimed") {
    const claim = segment.claim;
    const note = claimVisibleNote(claim);
    const who = drawable.label === claim.username ? null : claim.username;
    return [who, note].filter(Boolean).join("・") || null;
  }
  if (segment?.kind === "free") return null;
  return drawable.slot.note?.trim() || null;
}

/**
 * 90 → 「90分」、120 → 「2時間」、750 → 「12時間30分」 (v1.83)。
 * 練習のコマ (70分・90分・110分) は分のまま読む方が早いので2時間未満は分で出す。
 * それより長いと「750分」のように一目で長さが分からなくなっていた
 */
function minutesLabel(minutes: number): string {
  if (minutes < 120) return `${minutes}分`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)}時間${rest ? `${rest}分` : ""}`;
}

function slotColor(slot: DayBlock) {
  if (slot.status === "unavailable") return SLOT_UNAVAILABLE_COLOR;
  const code = slot.genreCode as GenreCode | null;
  return code && code in GENRE_COLORS
    ? GENRE_COLORS[code]
    : SLOT_UNAVAILABLE_COLOR;
}

function slotLabel(slot: DayBlock): string {
  if (slot.status === "unavailable") return "×";
  const generations = slot.targetGenerations?.length
    ? `(${slot.targetGenerations.join("・")}期)`
    : "";
  return `${slot.genreCode ?? "?"}${generations}`;
}

/**
 * ブロックタップで開く詳細 (SPEC §6.1)
 * 時間・部屋・ジャンル/申請者・note、自分の申請なら取消ボタン。
 * 空きブロックからは申請シートへ進む。
 */
function DetailModal({
  drawable,
  date,
  currentUserId,
  onClose,
  onClaim,
}: {
  drawable: Drawable;
  date: DateString;
  currentUserId: string;
  onClose: () => void;
  onClaim: (
    slot: DayBlock,
    range: { startTime: string; endTime: string },
    usageType: ClaimChoice,
  ) => void;
}) {
  const router = useRouter();
  const roomById = useRoomById();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canWrite = useCanWrite();
  const room = roomById.get(drawable.roomId);
  const segment = drawable.segment;
  const claim = segment?.kind === "claimed" ? segment.claim : null;
  // 閲覧のみ (v1.30) は申請しない。空いていることは分かるが、ボタンは出さない
  const canClaim = segment?.kind === "free" && canWrite;
  // 取消は本人 or 折衝以上 (SPEC §6.1-5)。最終的な可否は RLS del_claims が決める
  /*
   * **取り消せるのは申請した本人だけ** (v1.22)。
   * 以前は折衝以上にも出していたが、他人の申請を取り消せてしまうと
   * 報告があった。申請は「その人がその時間に練習する」という本人の
   * 意思表示で、消えたことに本人が気づく手段が無い。
   * RLS 側 (del_claims) でも本人だけに絞ってある。
   * バトル・セッション会はサークルの予定なので、申請できる人なら誰でも取り消せる (§3.9)
   */
  const canClaimForEvent = useCanClaimForEvent();
  const canCancel = claim
    ? claim.userId === currentUserId || (isEventClaim(claim.usageType) && canClaimForEvent)
    : false;
  const visibleNote = claim ? claimVisibleNote(claim) : null;

  async function cancelClaim() {
    if (!claim) return;
    if (
      !await confirmAction(
        `${formatTimeRange(claim.startTime, claim.endTime)} の申請を取り消しますか?`,
      )
    ) {
      return;
    }
    setPending(true);
    setError(null);

    const supabase = createClient();
    const { error: deleteError } = await supabase
      .from("claims")
      .delete()
      .eq("id", claim.id);

    setPending(false);
    if (deleteError) {
      setError(dbErrorMessage("取消に失敗しました", deleteError));
      return;
    }
    showToast("申請を取り消しました");
    onClose();
    router.refresh();
  }

  // 画面の中央の窓 (v1.83。Haru「この画面の中央に…外側をタップしたら消えるようにしよう」)
  return (
    <CenterCard title={drawable.label} label="コマの詳細" onClose={onClose}>
        <dl className="mt-3 space-y-1.5 text-[15px]">
          <div className="flex gap-3">
            <dt className="w-16 shrink-0 text-[var(--muted)]">日時</dt>
            <dd>
              {formatDateLabel(date)}{" "}
              {formatTimeRange(drawable.startTime, drawable.endTime)}
            </dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-16 shrink-0 text-[var(--muted)]">場所</dt>
            <dd>{room?.name ?? "-"}</dd>
          </div>
          {claim ? (
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 text-[var(--muted)]">申請者</dt>
              <dd>{claim.username}</dd>
            </div>
          ) : null}
          {visibleNote ? (
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 text-[var(--muted)]">メモ</dt>
              <dd className="whitespace-pre-wrap break-words">{visibleNote}</dd>
            </div>
          ) : null}
          {drawable.slot.targetGenerations?.length ? (
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 text-[var(--muted)]">対象</dt>
              <dd>{drawable.slot.targetGenerations.join("・")}期</dd>
            </div>
          ) : null}
          {drawable.slot.note ? (
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 text-[var(--muted)]">メモ</dt>
              <dd>{drawable.slot.note}</dd>
            </div>
          ) : null}
        </dl>

        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-[var(--danger-bg)] px-3 py-2 text-sm text-[var(--danger-fg)]"
          >
            {error}
          </p>
        ) : null}

        {/* 職員に見せる施設の予約表を大きく一番上に (v1.73 / v1.83。Haru「基本予約票が見えるボタンを大きくして」) */}
        {room ? <ReservationSheetButton date={date} sections={[room.section]} prominent={canClaim} /> : null}

        {/* 用途ごとの申請は小さく同じ大きさで横に並べる (v1.83。左右いっぱいのボタンはやめる) */}
        {canClaim ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {claimChoices(canClaimForEvent).map(({ usageType, label }) => (
              <button
                key={usageType}
                type="button"
                onClick={() =>
                  onClaim(
                    drawable.slot,
                    { startTime: drawable.startTime, endTime: drawable.endTime },
                    usageType,
                  )
                }
                className={centerCardChoiceClass}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}

        {canCancel ? (
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={cancelClaim}
              disabled={pending}
              className="rounded-full px-4 py-2 text-[15px] font-semibold text-[var(--danger-fg)] active:opacity-70 disabled:opacity-50"
            >
              {pending ? "取消中…" : "申請を取り消す"}
            </button>
          </div>
        ) : null}
    </CenterCard>
  );
}

/**
 * 部屋名の括弧を落とす (「練習室1(フレスコ)」→「練習室1」)。
 * 建物は上の見出しの行に出ているので、細い列では繰り返さない (v1.31.10)
 */
function shortRoomName(name: string): string {
  return name.replace(/[(（][^)）]*[)）]$/, "") || name;
}
