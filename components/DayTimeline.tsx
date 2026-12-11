"use client";

import { useEffect, useRef, useState } from "react";

import { eventBlockStyle } from "@/lib/event-style";
import { packLanes, timelineAxis } from "@/lib/timeline";
import { formatDateLabel, formatTimeRange, fromMinutes, toMinutes } from "@/lib/time";
import type { DateString } from "@/lib/types";

/**
 * 日別の縦タイムライン (SPEC.md §6.3 / §6.4)
 *
 * **行=時間軸のみ・列なし** (Appleカレンダー様式)。タブ②とタブ③が共用する。
 * タブ①の DayGrid は「列=部屋」が固定なので別物で、こちらは
 * 重なった予定を横に並べて逃がす (lib/timeline.ts の packLanes)。
 *
 * タップしたときに何を開くかは呼び出し側が決める。タブ②③では出欠管理窓
 * (§6.4.2) を開くが、空き申請など対象外のものもあるため。
 */

export interface TimelineEvent {
  key: string;
  startTime: string;
  endTime: string;
  title: string;
  /** 場所や補足。狭いときは落とす */
  subtitle?: string;
  color: { bg: string; fg: string };
  /**
   * 薄く出す (v1.30 §6.7.7)。他ジャンルの練習と空きコマ。
   * 全体を見渡せるが、自分の予定を探す邪魔をしない濃さにする
   */
  pale?: boolean;
  /**
   * 右の列に置く (v1.50.4)。他ジャンルの練習と空き。指定が無ければ `pale` と同じ。
   * 他ジャンルの練習は濃く出すようにしたので、置き場所と薄さを分けた
   */
  side?: boolean;
  /**
   * 時間を埋めるだけの予定 (「空き」)。**折りたたみの判断に使わない** (v1.31.5)。
   * 空きは長い時間帯に広がるので、数えると1日がほぼ埋まって何も畳めない
   */
  filler?: boolean;
}

/** 1時間 32px (v1.31.5。48px では朝から晩までが何画面にもなった) */
const PX_PER_MINUTE = 32 / 60;
/** 折りたたんだ時間帯の1行の高さ */
const FOLD_HEIGHT = 22;
/** 練習の無い時間がこれだけ続いたら折りたたむ (分)。1時間だけの隙間は畳んでも短くならない */
const MIN_FOLD_MINUTES = 120;
const TIME_COLUMN_WIDTH = 44;
/**
 * 重なった予定の1列の最小幅 (px。v1.50.4)。全ジャンルを足すと右の列が9つに割れ、
 * 潰れて押せなかった。収まらないときは予定の部分だけ横にスクロールする
 */
const MIN_LANE_WIDTH = 84;
/** 自分の予定の列は右の列より広く取る (重さ。v1.30 の 62% : 37% に近い) */
const MINE_LANE_WEIGHT = 1.6;
/**
 * ブロックの高さで、文字の大きさと余白を変える (v1.51.2)。
 * 余白と2行の文字の合計より低いブロックで2行を出すと、上下が切れて読めなかった。
 *   ROOMY 以上 … 13px・余白 8px・2行
 *   TWO_LINE 以上 … 12px・余白 2px・2行 (70分の練習でも時刻まで出す。v1.51.2)
 *   それ未満 … 12px・名前だけ1行
 */
const ROOMY_BLOCK_HEIGHT = 52;
const TWO_LINE_BLOCK_HEIGHT = 34;

export function DayTimeline({
  date,
  events,
  allDay = [],
  emptyMessage = "予定はありません",
  onSelect,
}: {
  date: DateString;
  events: TimelineEvent[];
  /**
   * 終日の予定 (v1.30。イベント・締切)。時間軸には置けないので、
   * タイムラインの上に1行ずつ並べる (Apple カレンダーの「終日」と同じ)
   */
  allDay?: TimelineEvent[];
  emptyMessage?: string;
  onSelect?: (event: TimelineEvent) => void;
}) {
  // 開いた折りたたみ (日付ごと。「折りたたむ」で閉じ直せる)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const allDayRows =
    allDay.length > 0 ? (
      <ul className="space-y-1 border-b border-[var(--separator)] p-1.5">
        {allDay.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              disabled={!onSelect}
              onClick={() => onSelect?.(item)}
              // 終日の予定は色の地に白い文字 (Apple のカレンダーと同じ。時刻のある予定と見分ける)
              className="flex h-7 w-full items-center gap-2 rounded-[6px] px-2.5 text-left text-[13px]"
              style={{ backgroundColor: item.color.bg, color: item.color.fg }}
            >
              <span className="min-w-0 flex-1 truncate font-semibold">{item.title}</span>
              {item.subtitle ? (
                <span className="shrink-0 truncate opacity-85">{item.subtitle}</span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    ) : null;

  if (events.length === 0) {
    if (allDayRows) {
      return <div className="rounded-2xl bg-[var(--cell)]">{allDayRows}</div>;
    }
    return (
      <p className="rounded-xl bg-[var(--cell)] px-4 py-8 text-center text-sm text-[var(--muted)]">
        {formatDateLabel(date)} の{emptyMessage}
      </p>
    );
  }

  const axis = timelineAxis(events);
  const segments = foldSegments(axis, events).map((segment) => ({
    ...segment,
    folded: segment.foldable && !expanded.has(`${date}|${segment.start}`),
  }));
  // 分 → 上からの位置。畳んだ区間の中は FOLD_HEIGHT に縮めて比例で置く
  const y = (minute: number): number => {
    let top = 0;
    for (const segment of segments) {
      const length = segment.end - segment.start;
      const segmentHeight = segment.folded ? FOLD_HEIGHT : length * PX_PER_MINUTE;
      if (minute <= segment.end) {
        const within = Math.max(0, minute - segment.start);
        return top + (segment.folded ? (within / length) * FOLD_HEIGHT : within * PX_PER_MINUTE);
      }
      top += segmentHeight;
    }
    return top;
  };
  const height = y(axis.end);
  /*
   * **薄い予定 (他ジャンル・空き) は右側の別の列に並べる** (v1.30)。
   * 同じ時間に9ジャンルの練習があると、混ぜて横に割ったとき自分の予定が
   * 1/10 の幅に潰れる。自分の予定は左の広い列を、重なり合うぶんだけで割る。
   */
  const onSide = (event: TimelineEvent) => event.side ?? Boolean(event.pale);
  // 畳んだ時間帯の中で終わる予定 (朝の空きなど) は描かない (v1.51.2)。帯の文字と重なり、
  // 見えない列のぶんだけ他の列が細くなっていた。開けば出る
  const shown = events.filter((event) => {
    const start = toMinutes(event.startTime);
    const end = toMinutes(event.endTime);
    return !segments.some((s) => s.folded && start >= s.start && end <= s.end);
  });
  const mine = packLanes(shown.filter((event) => !onSide(event)));
  const side = packLanes(shown.filter(onSide));
  const mineLanes = Math.max(0, ...mine.map((p) => p.lanes));
  const sideLanes = Math.max(0, ...side.map((p) => p.lanes));
  // 列の重さで左右を分ける。1列ずつなら 62% : 38% (v1.30 と同じ見た目)
  const weight = mineLanes * MINE_LANE_WEIGHT + sideLanes;
  const boundary = mineLanes === 0 || sideLanes === 0 ? null : (mineLanes * MINE_LANE_WEIGHT * 100) / weight;
  const regions = {
    mine: [0, boundary ?? 100],
    side: [boundary === null ? 0 : boundary + 0.5, 100],
  };
  const packed = [
    ...mine.map((p) => ({ ...p, region: regions.mine })),
    ...side.map((p) => ({ ...p, region: regions.side })),
  ];
  const minWidth = Math.round(weight * MIN_LANE_WIDTH);

  // 目盛は開いている区間だけ。畳んだ区間の両端も、1行の見出しが時刻を示すので描かない (重なる)
  const hours: number[] = [];
  for (let m = axis.start; m <= axis.end; m += 60) {
    const inFold = segments.some((s) => s.folded && m >= s.start && m <= s.end);
    if (!inFold) hours.push(m);
  }

  return (
    <div className="rounded-2xl bg-[var(--cell)]">
      {allDayRows}
      {/* 上下に余白を置く (端の時刻の文字が枠で切れないように) */}
      <div className="py-3">
      <div className="relative flex" style={{ height }}>
        {/* 時間軸 */}
        <div
          className="relative shrink-0"
          style={{ width: TIME_COLUMN_WIDTH }}
        >
          {hours.map((m) => (
            <span
              key={m}
              className="absolute right-1.5 -translate-y-1/2 text-[11px] text-[var(--muted)] tabular-nums"
              style={{ top: y(m) }}
            >
              {fromMinutes(m)}
            </span>
          ))}
        </div>

        {/* 予定の部分だけ横にスクロールする (v1.50.4)。時刻の列は動かさない */}
        <LaneScroller height={height} minWidth={minWidth}>
          {hours.map((m) => (
            <div
              key={m}
              className="absolute inset-x-0 border-t border-[var(--border)]"
              style={{ top: y(m) }}
            />
          ))}

          {packed.map(({ item, lane, lanes, region }) => {
            const [from, to] = region;
            const laneWidth = (to - from) / lanes;
            // 畳んだ時間帯から始まる予定 (朝からの空きなど) は、畳んだ帯の下から描く (v1.51.2)。
            // 帯の中に頭を置くと、帯の文字と予定の名前が重なっていた
            const start = toMinutes(item.startTime);
            const fold = segments.find((s) => s.folded && start >= s.start && start < s.end);
            const top = fold ? y(fold.end) : y(start);
            const blockHeight = Math.max(0, y(toMinutes(item.endTime)) - top);
            const size =
              blockHeight >= ROOMY_BLOCK_HEIGHT
                ? "px-2.5 py-2 text-[13px] leading-[16px]"
                : blockHeight >= TWO_LINE_BLOCK_HEIGHT
                  ? "px-2 py-[2px] text-[12px] leading-[15px]"
                  : "px-2 py-0.5 text-[12px] leading-[15px]";
            const compact = blockHeight < TWO_LINE_BLOCK_HEIGHT;
            const range = formatTimeRange(item.startTime, item.endTime);

            return (
              <button
                key={item.key}
                type="button"
                disabled={!onSelect}
                onClick={() => onSelect?.(item)}
                title={`${range} ${item.title}${item.subtitle ? `・${item.subtitle}` : ""}`}
                aria-label={`${range} ${item.title}${item.subtitle ? `・${item.subtitle}` : ""}`}
                // ボタンは中身を縦の中央に寄せるので、上詰めを明示する。
                // 長いブロックだと見出しが開始時刻から離れた位置に出てしまう
                // 予定のブロック (v1.65): 色を混ぜた地・濃い文字・強い色の外周と左の帯
                className={`absolute flex flex-col justify-start overflow-hidden rounded-[8px] text-left ${size} ${blockHeight >= ROOMY_BLOCK_HEIGHT ? "gap-0.5" : ""}`}
                style={{
                  top,
                  height: blockHeight,
                  // 重なった予定は横に分ける。1件のときは全幅
                  left: `calc(${from + lane * laneWidth}% + 2px)`,
                  width: `calc(${laneWidth}% - 4px)`,
                  ...eventBlockStyle(item.color.bg, item.pale),
                }}
              >
                {/* 文字1行ぶんも無い短いブロックは色だけ (押すと中身が見られる) */}
                {blockHeight >= 16 ? (
                  <span className="block truncate font-semibold">{item.title}</span>
                ) : null}
                {compact ? null : (
                  <span className="block truncate tabular-nums">
                    {range}
                    {item.subtitle ? `・${item.subtitle}` : ""}
                  </span>
                )}
              </button>
            );
          })}
        </LaneScroller>

        {/*
         * 畳んだ時間帯。時間軸の列もまたいで全幅に置き、押すと開く。
         * 中を通る「空き」は下に縮めて見えるよう、背景は少し透かす
         */}
        {segments
          .filter((segment) => segment.folded)
          .map((segment) => (
            <button
              key={segment.start}
              type="button"
              onClick={() =>
                setExpanded((prev) => new Set(prev).add(`${date}|${segment.start}`))
              }
              aria-label={`${fromMinutes(segment.start)}〜${fromMinutes(segment.end)} を開く`}
              // 帯は細いままにし、押せる範囲だけ上下に広げる (v1.32.7)
              className="absolute inset-x-0 z-10 flex items-center gap-1.5 border-y border-dashed border-[var(--border)] bg-[var(--cell)]/80 px-2 text-[11px] text-[var(--muted)] tabular-nums before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-['']"
              style={{ top: y(segment.start), height: FOLD_HEIGHT }}
            >
              <span>
                {fromMinutes(segment.start)}〜{fromMinutes(segment.end)}
              </span>
              <span aria-hidden>⌄</span>
            </button>
          ))}

        {/*
         * 開いた時間帯には「折りたたむ」を置く (v1.31.5)。その時間帯には
         * 空き以外の予定が無いので、左の広い列の頭に置いても予定とは重ならない
         */}
        {segments
          .filter((segment) => segment.foldable && !segment.folded)
          .map((segment) => (
            <button
              key={`fold-${segment.start}`}
              type="button"
              onClick={() =>
                setExpanded((prev) => {
                  const next = new Set(prev);
                  next.delete(`${date}|${segment.start}`);
                  return next;
                })
              }
              aria-label={`${fromMinutes(segment.start)}〜${fromMinutes(segment.end)} を折りたたむ`}
              className="absolute z-10 flex min-h-8 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--cell)] px-3 py-1 text-[12px] text-[var(--tint)] tabular-nums"
              style={{ top: y(segment.start) + 4, left: TIME_COLUMN_WIDTH + 6 }}
            >
              <span aria-hidden>⌃</span>
              <span>
                {fromMinutes(segment.start)}〜{fromMinutes(segment.end)} を折りたたむ
              </span>
            </button>
          ))}
      </div>
      </div>

      {/*
       * 「自分の予定を押すと出欠…」の注記は v1.31.9 でやめた。10px の文字が
       * 読みにくく、同じことは ? の「欠席・遅刻を伝える」で引ける
       */}
    </div>
  );
}

/**
 * 時間軸を「開いておく区間」と「畳める区間」に分ける (v1.31.5)。
 *
 * 1時間ごとに、空き以外の予定が掛かっているかを見る。掛かっていない時間が
 * MIN_FOLD_MINUTES 以上続いたところを畳める区間にする。空き以外の予定が
 * 1件も無い日は畳まない (空きしか無い日に全部畳むと何も見えない)。
 */
function foldSegments(
  axis: { start: number; end: number },
  events: TimelineEvent[],
): { start: number; end: number; foldable: boolean }[] {
  const busy = events.filter((event) => !event.filler);
  if (busy.length === 0) return [{ start: axis.start, end: axis.end, foldable: false }];

  const isBusy = (from: number, to: number) =>
    busy.some((event) => toMinutes(event.startTime) < to && toMinutes(event.endTime) > from);

  const segments: { start: number; end: number; foldable: boolean }[] = [];
  let m = axis.start;
  while (m < axis.end) {
    const next = Math.min(m + 60, axis.end);
    const free = !isBusy(m, next);
    const last = segments[segments.length - 1];
    if (last && last.foldable === free) last.end = next;
    else segments.push({ start: m, end: next, foldable: free });
    m = next;
  }
  // 短い隙間は畳まない (開いた区間に戻して隣とつなぐ)
  const merged: typeof segments = [];
  for (const segment of segments) {
    const foldable = segment.foldable && segment.end - segment.start >= MIN_FOLD_MINUTES;
    const last = merged[merged.length - 1];
    if (last && !last.foldable && !foldable) last.end = segment.end;
    else merged.push({ ...segment, foldable });
  }
  return merged;
}

/**
 * 予定の部分の横スクロール (v1.50.4)。
 *
 * はみ出すときだけ `.h-scroll` を付ける。付けると日の横スワイプ (DaySwipe) が
 * この中で効かなくなるので、収まっている日は今までどおりスワイプで日を移れる。
 */
function LaneScroller({
  height,
  minWidth,
  children,
}: {
  height: number;
  minWidth: number;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  // 右にまだ隠れている予定があるか。端を影で示す (v1.50.4。横に動かせると気づけなかった)
  const [moreRight, setMoreRight] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const check = () => {
      setOverflows(element.scrollWidth > element.clientWidth + 1);
      setMoreRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 1);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    element.addEventListener("scroll", check, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", check);
    };
  }, [minWidth]);

  return (
    <div className="relative min-w-0 flex-1" style={{ height }}>
      <div
        ref={ref}
        className={`h-full overflow-y-hidden ${overflows ? "h-scroll overflow-x-auto" : "overflow-x-hidden"}`}
      >
        <div className="relative h-full" style={{ minWidth }}>
          {children}
        </div>
      </div>
      {overflows && moreRight ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--cell)] to-transparent"
        />
      ) : null}
    </div>
  );
}
