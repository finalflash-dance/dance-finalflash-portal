"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  AttendanceSheet,
  type AttendanceTarget,
} from "@/components/AttendanceSheet";
import { ClaimSheet } from "@/components/ClaimSheet";
import { CenterCard } from "@/components/CenterCard";
import { EventAnswers } from "@/components/EventAnswers";
import { DayGrid, type DayBlock } from "@/components/DayGrid";
import { LabelCalendar, todayStyle } from "@/components/LabelCalendar";
import { DaySwipe } from "@/components/motion/DaySwipe";
import { FreeSlotMenu } from "@/components/FreeSlotMenu";
import { saveHomeSnapshot } from "@/lib/home-cache";
import {
  UPCOMING_EVENTS_VISIBLE,
  upcomingEventDateText,
  upcomingEventToMyEvent,
  upcomingEventWhen,
  type UpcomingEvent,
} from "@/lib/upcoming-events";
import { homeDateFromSearch, isInRange } from "@/lib/home-date";
import { Sheet } from "@/components/Sheet";
import {
  GroupHeader,
  ImportantBadge,
  Segmented,
  Switch,
  fillButtonClass,
  groupClass,
  primaryButtonClass,
} from "@/components/ui";
import {
  claimDisplayLabel,
  claimTitle,
  claimVisibleNote,
  freeRanges,
  isListedFree,
  isEventClaim,
  type ClaimChoice,
  type ClaimGenreOption,
  type TimeRange,
} from "@/lib/claims";
import {
  CIRCLE_EVENT_COLOR,
  GENRES,
  GENRE_COLORS,
  SLOT_CLAIMED_COLOR,
  SLOT_OPEN_COLOR,
  type GenreCode,
} from "@/lib/constants";
import { spanNote } from "@/lib/day-span";
import { eventColor, expandMyEvents } from "@/lib/event-display";
import {
  DEFAULT_HOME_LAYOUT,
  HOME_LAYOUT_EVENT,
  readHomeLayout,
  type HomeLayout,
  type HomeSection,
} from "@/lib/home-layout";
import { numberColor } from "@/lib/numbers";
import { useRoomById } from "@/lib/rooms";
import { roundTitle, type ScheduleRound } from "@/lib/scheduling/round";
import {
  CLAIM_STEP_MINUTES,
  addDays,
  addMonths,
  daysInMonth,
  formatDate,
  formatDateLabel,
  fromMinutes,
  getWeekday,
  nowTimeInTokyo,
  parseDate,
  startOfMonth,
  toMinutes,
} from "@/lib/time";
import type { DateString, MyEvent } from "@/lib/types";

/**
 * ホーム (SPEC.md §6.7.13 / v1.31)
 *
 * 既定の並び (v1.31.8): 1週間の帯 (押すと月表示) + 選んだ日の予定 →
 *             近い締切 → 今日空いている部屋 → 鍵まわりの入口
 * 並びと表示/非表示は設定の「ホームの並び」で変えられる (v1.31.6)。
 * 今日の予定は、開いた直後に今日を選んでいる「選んだ日の予定」で見る
 * (以前は上に「今日」の欄があり、同じ予定を2回出していた)。
 *
 * **開いてすぐ見たいものだけを置く。** 鍵のボードは /keys、お知らせはベルへ。
 *
 * 週の帯は横スクロール + スナップで動かす。慣性の動きを端末そのものに任せると、
 * 自前でなぞるより iPhone の標準に近く、なめらかに感じる。
 */

const GENRE_ORDER: string[] = GENRES.map((g) => g.code);
const FILTER_STORAGE_KEY = "calendar-filter-v2";
const VIEW_STORAGE_KEY = "calendar-day-view-v2";
const MONTH_OPEN_KEY = "calendar-month-open";

export interface UpcomingDeadline {
  id: string;
  title: string;
  dueDate: DateString;
  dueTime: string | null;
  url: string | null;
  important: boolean;
  /** メモ (金額・払い方など。v1.35)。押すと詳細に出る */
  note?: string | null;
}

export interface KeysSummary {
  /** 今日開錠済みの練習場所の数 */
  unlocked: number;
  /** 部室の鍵を今持っている人 */
  holder: string | null;
}

/**
 * 絞り込み (§6.7.13 / v1.58)。**既定は自分の予定だけ**で、他ジャンルの公式練・ほかの空き申請・空きを足していく。
 * 自分の予定とイベント・締切は常に出る。
 */
interface Filter {
  genres: string[];
  free: boolean;
  claims?: boolean;
  /** 3役が足す、参加していないナンバーの練習 (ナンバーの id。v1.68) */
  numbers?: string[];
}
const DEFAULT_FILTER: Filter = { genres: [], free: false, claims: false, numbers: [] };

/** 「時間」は v1.83 でやめた (Haru「時間ビューは一旦消そう」)。保存済みの "time" は一覧として読む */
type DayView = "list" | "rooms";

/**
 * 端末に残した表示の選び方 (月表示・一覧/時間/部屋・絞り込み・並び) を、1度読んだら覚えておく (v1.73)。
 * 以前は描いたあとで毎回読み直していたので、ホームに戻るたび・月を大きく動かして読み直すたびに
 * 週の帯 → 月表示、一覧 → 部屋と一瞬で切り替わり、画面がガタついた (Haru「カレンダーを切り替えるときに一瞬ガタってなる」)。
 * 最初の読み込みだけはサーバーの描画とそろえるため描いたあとで読む。2回目からはこれで最初から同じ形に描く。
 */
let homePrefsMemo: {
  monthOpen: boolean;
  dayView: DayView;
  filter: Filter;
  layout: HomeLayout;
} | null = null;

/** 描く前 (画面に出る前) に読む。サーバーでは何もしない */
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function CalendarHome({
  rangeStart,
  rangeEnd,
  initialDate,
  today,
  events,
  blocksByDate,
  numbers,
  myGenres,
  genreCodes,
  isOb,
  currentUserId,
  upcomingDeadlines,
  upcomingEvents = [],
  keysSummary,
  keysHref = "/keys",
  staffHref = null,
  scheduleRound = null,
  otherNumbers = [],
  otherNumberEvents = [],
  stale = false,
}: {
  /** 読み込んである範囲 (表示中の月の前後1か月) */
  rangeStart: DateString;
  rangeEnd: DateString;
  initialDate: DateString;
  today: DateString;
  events: MyEvent[];
  /** 範囲 (と今日) の公開済みコマ。OB は空 */
  blocksByDate: Record<DateString, DayBlock[]>;
  /** 所属ナンバー (絞り込み・申請シートの選択肢) */
  numbers?: { id: string; name: string }[];
  /** 自分の1〜3ジャン (申請シートの選択肢) */
  myGenres?: ClaimGenreOption[];
  /** 自分の1〜3ジャン */
  genreCodes: string[];
  isOb: boolean;
  currentUserId: string;
  upcomingDeadlines: UpcomingDeadline[];
  /** 近いイベント (今日から60日先まで。v1.76)。OB は縦イベなど見せるものだけ */
  upcomingEvents?: UpcomingEvent[];
  /** 鍵の入口の要約 (現役のみ。OB は null) */
  keysSummary: KeysSummary | null;
  /** 鍵の入口の行き先。デモ画面 (/demo) だけ差し替える */
  keysHref?: string;
  /** 運営の画面への入口 (折衝・3役・オーガナイザーだけ。v1.43) */
  staffHref?: string | null;
  /** 受付中の日程調整 (§6.8 / v1.32.2)。あればホームの一番上にカードを出す */
  scheduleRound?: ScheduleRound | null;
  /** 3役だけ。参加していない進行中のナンバー (絞り込みで練習を足せる。v1.68) */
  otherNumbers?: { id: string; name: string }[];
  /** 3役だけ。otherNumbers の練習 (範囲内) */
  otherNumberEvents?: MyEvent[];
  /** 端末に残した前回の内容を出している (読み込み中。v1.42)。残し直さない */
  stale?: boolean;
}) {
  const router = useRouter();
  // 表示した内容を端末に残す (次に開いたとき、読み込み中に出す。§13.1 / v1.42)
  useEffect(() => {
    if (stale || keysHref !== "/keys") return; // デモの見本 (/demo) は残さない
    saveHomeSnapshot({
      rangeStart, rangeEnd, initialDate, today, events, blocksByDate, numbers, myGenres, genreCodes,
      isOb, currentUserId, upcomingDeadlines, upcomingEvents, keysSummary, staffHref, scheduleRound,
      otherNumbers, otherNumberEvents,
    });
    // 同じ描画の内容なので、どれかが変わったときだけ残し直せばよい
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale, events, blocksByDate, upcomingDeadlines, upcomingEvents, keysSummary, staffHref]);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  // 戻るで着いたとき、Next はアドレスを書き換える前の描画を出すことがある
  // (設定から戻ると 10/1 などになっていた。v1.69)。描いたあとでアドレスの日付に合わせ直す
  useEffect(() => {
    if (stale) return;
    const wanted = homeDateFromSearch(window.location.search, today);
    if (wanted === initialDate) return;
    if (isInRange(wanted, rangeStart, rangeEnd)) {
      setSelectedDate(wanted);
    } else {
      const path = window.location.pathname;
      router.replace(wanted === today ? path : `${path}?date=${encodeURIComponent(wanted)}`);
    }
    // 着いたときに1回だけ合わせる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** 日を変えた向き。中身を滑らせて入れ替えるのに使う */
  const [direction, setDirection] = useState<"left" | "right" | null>(null);
  const [filter, setFilter] = useState<Filter>(() => homePrefsMemo?.filter ?? DEFAULT_FILTER);
  const [dayView, setDayView] = useState<DayView>(() => {
    const view = homePrefsMemo?.dayView ?? "list";
    return view === "rooms" && isOb ? "list" : view;
  });
  /** 表示のしかたを変えた向き。日を変えた向き (direction) とは別に持つ */
  const [viewDirection, setViewDirection] = useState<"left" | "right" | null>(null);
  // 読み直し (端に近づいたとき。v1.35) で作り直されても、月表示を開いたままにする
  const [monthOpen, setMonthOpenState] = useState(() => homePrefsMemo?.monthOpen ?? false);
  /**
   * 週の帯 ↔ 月表示を動かして切り替えるか。端末の記憶を当てはめる間は動かさない
   * (開いたままの月表示が、ホームに来るたびに伸びて見えていた。v1.73)
   */
  const [collapseAnimated, setCollapseAnimated] = useState(() => homePrefsMemo !== null);
  const setMonthOpen = (update: (open: boolean) => boolean) =>
    setMonthOpenState((open) => {
      const next = update(open);
      try {
        sessionStorage.setItem(MONTH_OPEN_KEY, next ? "1" : "0");
      } catch {}
      if (homePrefsMemo) homePrefsMemo = { ...homePrefsMemo, monthOpen: next };
      return next;
    });
  const [layout, setLayout] = useState<HomeLayout>(() => homePrefsMemo?.layout ?? DEFAULT_HOME_LAYOUT);
  const [selected, setSelected] = useState<MyEvent | null>(null);
  const roomById = useRoomById();
  const [claiming, setClaiming] = useState<{
    date: DateString;
    slot: DayBlock;
    range: TimeRange;
    usageType?: ClaimChoice;
  } | null>(null);
  // 空きコマを押したときの窓 (予約表のボタン → 用途別の申請。v1.77)
  const [freeMenu, setFreeMenu] = useState<{
    date: DateString;
    slot: DayBlock;
    range: TimeRange;
  } | null>(null);

  // 端末に保存した選択は、描画後・画面に出る前に読む (サーバーでは読めないため)。
  // 2回目からは homePrefsMemo で最初から同じ形に描いているので、設定で並びを変えたときなどの差だけが直る (v1.73)
  useBeforePaint(() => {
    let monthOpenSaved = false;
    let filterSaved: Filter = DEFAULT_FILTER;
    let viewSaved: DayView = "list";
    try {
      monthOpenSaved = sessionStorage.getItem(MONTH_OPEN_KEY) === "1";
      const saved = JSON.parse(localStorage.getItem(FILTER_STORAGE_KEY) ?? "null");
      if (saved && Array.isArray(saved.genres)) {
        filterSaved = {
          genres: saved.genres,
          free: Boolean(saved.free),
          claims: Boolean(saved.claims),
          numbers: Array.isArray(saved.numbers) ? saved.numbers : [],
        };
      }
      const view = localStorage.getItem(VIEW_STORAGE_KEY);
      if (view === "rooms") viewSaved = view;
    } catch {}
    const layoutSaved = readHomeLayout();
    homePrefsMemo = {
      monthOpen: monthOpenSaved,
      dayView: viewSaved,
      filter: filterSaved,
      layout: layoutSaved,
    };
    setMonthOpenState(monthOpenSaved);
    setFilter(filterSaved);
    setDayView(viewSaved === "rooms" && isOb ? "list" : viewSaved);
    setLayout(layoutSaved);
    // 当てはめた形が描かれてから、切り替えの動きを付ける
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => setCollapseAnimated(true)),
    );
    return () => cancelAnimationFrame(frame);
  }, [isOb]);

  // ホームの並びも端末に保存してある。設定で変えたら同じタブでも追いかける
  useEffect(() => {
    const load = () => {
      const next = readHomeLayout();
      if (homePrefsMemo) homePrefsMemo = { ...homePrefsMemo, layout: next };
      setLayout(next);
    };
    window.addEventListener(HOME_LAYOUT_EVENT, load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener(HOME_LAYOUT_EVENT, load);
      window.removeEventListener("storage", load);
    };
  }, []);

  function changeFilter(next: Filter) {
    setFilter(next);
    if (homePrefsMemo) homePrefsMemo = { ...homePrefsMemo, filter: next };
    try {
      localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }

  function changeView(view: DayView) {
    // 押した向きへ中身を流す (v1.31.13)。一覧 → 部屋 の並びで右か左か
    const order: DayView[] = ["list", "rooms"];
    if (view !== dayView) {
      setViewDirection(order.indexOf(view) > order.indexOf(dayView) ? "right" : "left");
    }
    setDayView(view);
    if (homePrefsMemo) homePrefsMemo = { ...homePrefsMemo, dayView: view };
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, view);
    } catch {}
  }

  /** DaySwipe から日を変えたか (そのときは入ってくる動きも DaySwipe が付ける) */
  const swiped = useRef(false);
  const swipedClass = useRef(false);

  function selectDate(date: DateString) {
    if (date === selectedDate) return;
    // 読み込んだ範囲の外、または**端の2週間**に入ったら、その日を中心に読み直す
    // (v1.35)。端で止めると週の帯がそれ以上滑らなくなる (前後2か月を読み込む)
    if (date < addDays(rangeStart, 14) || date > addDays(rangeEnd, -14)) {
      router.push(`/?date=${encodeURIComponent(date)}`);
      return;
    }
    setDirection(date > selectedDate ? "right" : "left");
    // 滑らせて変えたときだけ、送り出した続きとして反対側から入れる
    swipedClass.current = swiped.current;
    swiped.current = false;
    setViewDirection(null);
    setSelectedDate(date);
    window.history.replaceState(
      null,
      "",
      date === today ? window.location.pathname : `?date=${encodeURIComponent(date)}`,
    );
  }

  // **日をまたぐ深夜練・複数日のイベントは日ごとに割る** (v1.21 / v1.30)。
  // 同じ日の中は終日を先頭に、あとは開始時刻順
  const entries = useMemo(() => sortEntries(expandMyEvents(events)), [events]);

  const eventsByDate = useMemo(() => {
    const map = new Map<DateString, MyEvent[]>();
    for (const entry of entries) {
      const list = map.get(entry.date) ?? [];
      list.push(entry.event);
      map.set(entry.date, list);
    }
    return map;
  }, [entries]);

  // 自分の公式練として既に出ているコマ。「ほかの練習」から外す
  const mySlotIds = useMemo(
    () =>
      new Set(events.filter((event) => event.kind === "genre").flatMap((e) => e.sourceIds)),
    [events],
  );

  // 3役が絞り込みで足した、参加していないナンバーの練習 (v1.68)。日をまたぐ練習は日ごとに割る
  const otherNumberEntries = useMemo(() => {
    const picked = new Set(filter.numbers ?? []);
    if (picked.size === 0) return [];
    return sortEntries(
      expandMyEvents(otherNumberEvents.filter((e) => e.numberId && picked.has(e.numberId))),
    );
  }, [otherNumberEvents, filter.numbers]);

  // 週の帯と月表示に出す予定。絞り込みで足した他ジャンルの公式練も、ジャンルごとに1件で後ろに足す
  // (v1.50.4。今までは自分の予定しか出ず、全ジャンルを足しても月表示が変わらなかった)
  const calendarByDate = useMemo(() => {
    if (filter.genres.length === 0 && otherNumberEntries.length === 0) return eventsByDate;
    const map = new Map(eventsByDate);
    for (const entry of otherNumberEntries) {
      map.set(entry.date, [...(map.get(entry.date) ?? []), entry.event]);
    }
    for (const [date, blocks] of Object.entries(blocksByDate)) {
      const byGenre = new Map<string, DayBlock[]>();
      for (const block of blocks) {
        if (block.status !== "genre" || !block.genreCode || mySlotIds.has(block.id)) continue;
        if (!filter.genres.includes(block.genreCode)) continue;
        byGenre.set(block.genreCode, [...(byGenre.get(block.genreCode) ?? []), block]);
      }
      if (byGenre.size === 0) continue;
      const others: MyEvent[] = [...byGenre.entries()]
        .sort(([a], [b]) => GENRE_ORDER.indexOf(a) - GENRE_ORDER.indexOf(b))
        .map(([genreCode, list]) => ({
          kind: "genre",
          sourceId: list[0].id,
          sourceIds: list.map((block) => block.id),
          date,
          startTime: list[0].startTime,
          endTime: list[0].endTime,
          title: `${genreCode} 公式練`,
          location: "",
          numberId: null,
          genreCode,
        }));
      map.set(date, [...(map.get(date) ?? []), ...others]);
    }
    return map;
  }, [eventsByDate, blocksByDate, filter.genres, mySlotIds, otherNumberEntries]);

  // 今日の日付の丸はその人の1ジャンの色 (v1.65)。genreCodes の先頭が1ジャン
  const todayColor = genreCodes[0]
    ? GENRE_COLORS[genreCodes[0] as GenreCode]
    : undefined;
  const todayBlocks = blocksByDate[today] ?? [];
  const dayBlocks = blocksByDate[selectedDate] ?? [];
  const otherGenres = GENRES.map((g) => g.code as string).filter(
    (code) => !genreCodes.includes(code),
  );

  // 欄の中身。並びと表示/非表示は設定の「ホームの並び」で変える (v1.31.6)
  const sections: Record<HomeSection, React.ReactNode> = {
    events: (
      <EventsSection
        today={today}
        events={upcomingEvents}
        onOpen={(event) => setSelected(upcomingEventToMyEvent(event))}
      />
    ),
    deadlines: isOb ? null : (
      <DeadlinesSection
        today={today}
        deadlines={upcomingDeadlines}
        onOpen={(deadline) => setSelected(deadlineEvent(deadline))}
      />
    ),
    freeRooms: isOb ? null : (
      <FreeRoomsToday
        blocks={todayBlocks}
        onClaim={(slot, range) => setFreeMenu({ date: today, slot, range })}
      />
    ),
    keys: keysSummary ? (
      <div className="space-y-2">
        <KeysEntry summary={keysSummary} href={keysHref} />
        <Link
          href="/history"
          className="flex min-h-[50px] items-center justify-between rounded-2xl bg-[var(--cell)] px-4 text-[16px] font-semibold active:opacity-70"
        >
          練習場所の使用記録 <span aria-hidden className="text-[18px] text-[var(--muted)]">›</span>
        </Link>
      </div>
    ) : null,
    staff: staffHref ? <StaffEntry href={staffHref} /> : null,
    calendar: (
      <>
        <section className="space-y-3" data-tour="calendar">
          <CalendarHeader
            selectedDate={selectedDate}
            today={today}
            monthOpen={monthOpen}
            onToday={() => selectDate(today)}
            onToggleMonth={() => setMonthOpen((open) => !open)}
            viewSwitch={
              <Segmented
                label="表示のしかた"
                value={dayView}
                onChange={changeView}
                size="large"
                options={[
                  { value: "list", label: "一覧" },
                  ...(isOb ? [] : [{ value: "rooms" as const, label: "部屋" }]),
                ]}
              />
            }
            filterButton={
              isOb ? null : (
                <FilterButton
                  filter={filter}
                  otherGenres={otherGenres}
                  myGenres={GENRE_ORDER.filter((code) => genreCodes.includes(code))}
                  myNumbers={numbers ?? []}
                  otherNumbers={otherNumbers}
                  onChange={changeFilter}
                  // 「今日」ボタンが出ている間は1行に収まらないので、文字を畳んで絵だけにする
                  compact={selectedDate !== today}
                />
              )
            }
          />

          {/*
            週の帯と月表示は、高さをなめらかに伸び縮みさせて切り替える
            (grid の 0fr ↔ 1fr。高さを数えずに中身なりで動かせる)
          */}
          {/* 2つの箱を1つにまとめる。閉じている方にも space-y の隙間が付き、帯と予定の間が空いた */}
          <div>
            <Collapse open={!monthOpen} animated={collapseAnimated}>
              <WeekStrip
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                selectedDate={selectedDate}
                today={today}
                eventsByDate={calendarByDate}
                onSelect={selectDate}
                todayColor={todayColor}
              />
            </Collapse>
            <Collapse open={monthOpen} animated={collapseAnimated}>
              <LabelCalendar
                basePath="/"
                monthAnchor={startOfMonth(selectedDate)}
                selectedDate={selectedDate}
                today={today}
                eventsByDate={calendarByDate}
                maxLabels={filter.genres.length > 0 ? 3 : 2}
                todayColor={todayColor}
                // 日を押しても月表示のまま (v1.31.10)。週に戻すのは日付のボタンで
                onSelectDate={selectDate}
                onChangeMonth={(diff) => {
                  // 同じ日付の前後の月へ (月末を越える日は、その月の末日に寄せる)
                  const { day } = parseDate(selectedDate);
                  const first = addMonths(selectedDate, diff);
                  const { year, month } = parseDate(first);
                  selectDate(formatDate(year, month, Math.min(day, daysInMonth(year, month))));
                }}
              />
            </Collapse>
          </div>
        </section>

        <section data-tour="day">
          {/* 予定を左右に滑らせると前後の日へ (v1.39。iPhone のカレンダーと同じ) */}
          <DaySwipe
            onSwipe={(to) => {
              swiped.current = true;
              selectDate(addDays(selectedDate, to === "next" ? 1 : -1));
            }}
          >
          {/* 日を変えたら、滑らせた向きに合わせて中身を少しずらして入れ替える */}
          <div
            key={`${selectedDate}-${dayView}`}
            className={
              viewDirection === "right"
                ? "view-in-right"
                : viewDirection === "left"
                  ? "view-in-left"
                  : swipedClass.current
                    ? "" // 滑らせて変えたときは DaySwipe が勢いのまま入れる (v1.75)
                    : direction === "right"
                      ? "page-in-right"
                      : direction === "left"
                        ? "page-in-left"
                        : ""
            }
          >
            {dayView === "rooms" && !isOb ? (
              <>
              {/* 部屋の表に入らない予定 (イベント・締切・ナンバー練・スタ練) を表の上に出す (v1.88。
                  Haru「部屋だとこういった予定が見えないのを修正したい」) */}
              <OutsideRoomsList
                date={selectedDate}
                entries={entries.filter((entry) => entry.date === selectedDate)}
                otherNumbers={otherNumberEntries.filter((entry) => entry.date === selectedDate)}
                blocks={dayBlocks}
                onSelect={setSelected}
                onOpenNumber={(id) => router.push(`/numbers/${id}`)}
              />
              <DayGrid
                date={selectedDate}
                blocks={dayBlocks}
                hideEmpty={hasOutsideRoomEntries(
                  [
                    ...entries.filter((entry) => entry.date === selectedDate),
                    ...otherNumberEntries.filter((entry) => entry.date === selectedDate),
                  ],
                  dayBlocks,
                )}
                currentUserId={currentUserId}
                myGenres={myGenres}
                myNumbers={numbers}
                // 公式練を押すと、一覧・時間と同じ出欠の窓を開く (v1.51.2)。
                // 同じジャンル・同じ時間の部屋はまとめて1つの練習として開く
                onOpenGenre={(slot) => {
                  const same = dayBlocks.filter(
                    (b) =>
                      b.status === "genre" &&
                      b.genreCode === slot.genreCode &&
                      b.startTime === slot.startTime &&
                      b.endTime === slot.endTime,
                  );
                  setSelected({
                    kind: "genre",
                    sourceId: slot.id,
                    sourceIds: same.map((b) => b.id),
                    date: selectedDate,
                    startTime: slot.startTime,
                    endTime: slot.endTime,
                    title: `${slot.genreCode ?? ""} 公式練`,
                    location: same
                      .map((b) => roomById.get(b.roomId)?.name ?? "")
                      .filter(Boolean)
                      .join("・"),
                    numberId: null,
                    genreCode: slot.genreCode,
                  });
                }}
                onOpenClaim={(slot, claim) => {
                  const note = claimVisibleNote(claim);
                  const location = roomById.get(slot.roomId)?.name ?? "";
                  const title = claimTitle(claim);
                  setSelected({
                    kind: "claim",
                    sourceId: claim.id,
                    sourceIds: [claim.id],
                    date: selectedDate,
                    startTime: claim.startTime,
                    endTime: claim.endTime,
                    title,
                    location,
                    numberId: claim.numberMasked ? null : (claim.numberId ?? null),
                    genreCode: claim.genreCode ?? null,
                    genreId: claim.genreId ?? null,
                    claimUsageType: claim.usageType,
                    claimOwnerId: claim.userId,
                    note,
                  });
                }}
              />
              </>
            ) : (
              <DayContent
                date={selectedDate}
                today={today}
                mine={entries.filter((entry) => entry.date === selectedDate)}
                blocks={dayBlocks}
                filter={filter}
                mySlotIds={mySlotIds}
                otherNumbers={otherNumberEntries.filter((entry) => entry.date === selectedDate)}
                onOpenNumber={(id) => router.push(`/numbers/${id}`)}
                onSelect={setSelected}
                onClaim={(slot, range) => setFreeMenu({ date: selectedDate, slot, range })}
                onShowRooms={() => changeView("rooms")}
              />
            )}
          </div>
          </DaySwipe>
        </section>
      </>
    ),
  };

  return (
    <>
      {/* 日程調整は期限のあるお願いなので、並びの設定に関係なく一番上に出す */}
      {/* 受付中の回。締め切ったあとも、答えた人には自分の回答を見る入口を残す (v1.68) */}
      {scheduleRound && (isAccepting(scheduleRound, today) || scheduleRound.answeredByMe) ? (
        <ScheduleRoundCard round={scheduleRound} today={today} />
      ) : null}
      {layout.order
        .filter((key) => !layout.hidden.includes(key))
        .map((key) => <Fragment key={key}>{sections[key]}</Fragment>)}

      {selected && (selected.kind === "event" || selected.kind === "deadline") ? (
        <EventDetailSheet
          event={selected}
          today={today}
          currentUserId={currentUserId}
          onClose={() => setSelected(null)} />
      ) : null}
      {selected && selected.kind !== "event" && selected.kind !== "deadline" ? (
        <AttendanceSheet
          target={attendanceTarget(selected)}
          title={selected.title}
          date={selected.date}
          startTime={selected.startTime}
          endTime={selected.endTime}
          location={selected.location}
          note={selected.note}
          color={eventColor(selected).bg}
          currentUserId={currentUserId}
          onClose={() => setSelected(null)}
        />
      ) : null}

      {freeMenu ? (
        <FreeSlotMenu
          date={freeMenu.date}
          roomId={freeMenu.slot.roomId}
          startTime={freeMenu.range.startTime}
          endTime={freeMenu.range.endTime}
          onClaim={(usageType) => {
            setClaiming({ ...freeMenu, usageType });
            setFreeMenu(null);
          }}
          onClose={() => setFreeMenu(null)}
        />
      ) : null}

      {claiming ? (
        <ClaimSheet
          date={claiming.date}
          slot={claiming.slot}
          initialRange={claiming.range}
          initialUsageType={claiming.usageType}
          roomBlocks={(blocksByDate[claiming.date] ?? []).filter(
            (block) => block.roomId === claiming.slot.roomId,
          )}
          currentUserId={currentUserId}
          myGenres={myGenres}
          myNumbers={numbers}
          onClose={() => setClaiming(null)}
        />
      ) : null}
    </>
  );
}

type Entry = ReturnType<typeof expandMyEvents>[number];

function sortEntries(entries: Entry[]): Entry[] {
  return [...entries].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const wholeA = isWholeDayEntry(a);
    const wholeB = isWholeDayEntry(b);
    if (wholeA !== wholeB) return wholeA ? -1 : 1;
    return a.startTime.localeCompare(b.startTime);
  });
}

/** 終日の予定か、複数日イベントの中日 (その日は丸1日) */
function isWholeDayEntry(entry: { event: MyEvent; startTime: string; endTime: string }): boolean {
  return (
    Boolean(entry.event.allDay) || (entry.startTime === "00:00" && entry.endTime === "24:00")
  );
}

/** 空き申請のジャンル練/ナンバー練も出欠管理窓へ繋ぐ (§6.4.2 / v1.58) */
function attendanceTarget(event: MyEvent): AttendanceTarget {
  if (event.kind === "genre") {
    return { kind: "slot", id: event.sourceId, ids: event.sourceIds };
  }
  if (event.kind === "number") {
    return { kind: "numberEvent", id: event.sourceId };
  }
  if (event.kind === "studio") {
    const genreId = GENRES.find((g) => g.code === event.genreCode)?.id;
    if (genreId !== undefined) {
      return { kind: "studioPractice", id: event.sourceId, genreId };
    }
  }
  if (event.kind === "claim") {
    if (event.claimUsageType === "genre") {
      const genreId =
        event.genreId ?? GENRES.find((g) => g.code === event.genreCode)?.id ?? null;
      if (genreId !== null) {
        return {
          kind: "claim",
          id: event.sourceId,
          usageType: "genre",
          genreId,
          ownerId: event.claimOwnerId ?? null,
        };
      }
    }
    if (event.claimUsageType === "number" && event.numberId) {
      return {
        kind: "claim",
        id: event.sourceId,
        usageType: "number",
        numberId: event.numberId,
        ownerId: event.claimOwnerId ?? null,
      };
    }
    return {
      kind: "info",
      claimId: event.sourceId,
      ownerId: event.claimOwnerId ?? null,
      eventClaim: isEventClaim(event.claimUsageType),
    };
  }
  return { kind: "info" };
}

// ---------- 日程調整のお願い (§6.8 / v1.32.2) ----------

function isAccepting(round: ScheduleRound, today: DateString): boolean {
  return round.status === "open" && today <= round.deadline;
}

function ScheduleRoundCard({ round, today }: { round: ScheduleRound; today: DateString }) {
  // 締め切ったあとは、自分の回答を見るだけの控えめな行 (v1.68)
  if (!isAccepting(round, today)) {
    return (
      <Link
        href="/schedule"
        prefetch
        className="flex items-center gap-3 rounded-2xl bg-[var(--cell)] px-4 py-3.5 active:opacity-80"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-semibold">{roundTitle(round)}の回答</span>
          <span className="block text-[14px] text-[var(--muted)]">受付は終わりました・自分の回答を見る</span>
        </span>
        <span aria-hidden className="text-[20px] text-[var(--muted)]">›</span>
      </Link>
    );
  }
  const days = daysBetween(today, round.deadline);
  const due = days <= 0 ? "今日まで" : days === 1 ? "明日まで" : `あと${days}日`;
  return (
    <Link
      href="/schedule"
      prefetch
      data-tour="schedule-round"
      className="flex items-center gap-3 rounded-2xl bg-[var(--tint-solid)] px-4 py-3.5 text-white active:opacity-80"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/20">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4M8.5 15.5l2 2 4-4" />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-bold">
          {roundTitle(round)}
          {round.answeredByMe ? " (回答済み)" : ""}
        </span>
        <span className="block text-[14px] opacity-90">
          {round.answeredByMe
            ? "自分の回答を見る・直す"
            : "出られる日を教えてください"}
          ・締切 {formatDateLabel(round.deadline)} ({due})
        </span>
      </span>
      <span aria-hidden className="text-[20px] opacity-80">›</span>
    </Link>
  );
}

// ---------- 近いイベント (§6.7.1 / §6.7.13 / v1.76) ----------

/**
 * 近いイベント。カレンダーの日を選ばなくても、これからの縦イベ・合宿などが目に入るようにする
 * (ダウ「カレンダーの下に…イベントも別に表示できたらあついかなって」)。
 * 押すと詳細の窓が開き、メモ (詳細・タイテ) を改行のまま読める。
 */
function EventsSection({
  today,
  events,
  onOpen,
}: {
  today: DateString;
  events: UpcomingEvent[];
  onOpen: (event: UpcomingEvent) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  if (events.length === 0) return null;
  const visible = showAll ? events : events.slice(0, UPCOMING_EVENTS_VISIBLE);
  const rest = events.length - visible.length;
  return (
    <section data-tour="events">
      <GroupHeader>近いイベント</GroupHeader>
      <ul className={groupClass}>
        {visible.map((event) => {
          const when = upcomingEventWhen(today, event);
          const soon = when === "今日" || when === "明日" || when === "開催中";
          const noteLine = event.note?.trim().split("\n")[0] ?? "";
          return (
            <li key={event.id}>
              <button
                type="button"
                onClick={() => onOpen(event)}
                className="flex min-h-[56px] w-full items-stretch gap-2.5 px-4 py-2 text-left active:bg-[var(--fill)]"
              >
                <span
                  className={`w-[52px] shrink-0 whitespace-nowrap text-right text-[14px] leading-[20px] tabular-nums ${
                    soon ? "font-semibold text-[var(--foreground)]" : "text-[var(--muted)]"
                  }`}
                >
                  {when}
                </span>
                <span
                  aria-hidden
                  className="mt-[5px] h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: CIRCLE_EVENT_COLOR.bg }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[16px] font-semibold leading-[20px]">
                    {event.title}
                  </span>
                  <span className="block text-[14px] leading-[20px] text-[var(--muted)] tabular-nums">
                    {upcomingEventDateText(event)}
                    {event.place ? ` · ${event.place}` : ""}
                  </span>
                  {noteLine ? (
                    <span className="block truncate text-[13px] leading-[18px] text-[var(--muted)]">
                      {noteLine}
                    </span>
                  ) : null}
                </span>
                <span aria-hidden className="self-center shrink-0 text-[17px] text-[var(--muted)]">›</span>
              </button>
            </li>
          );
        })}
        {rest > 0 ? (
          <li>
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="flex min-h-[44px] w-full items-center justify-center px-4 text-[15px] text-[var(--tint)] active:bg-[var(--fill)]"
            >
              ほか{rest}件を見る
            </button>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

// ---------- 近い締切 (§6.7.13 / v1.31.6) ----------

/** 近い締切の欄に出す件数 */
const DEADLINES_VISIBLE = 3;

/**
 * 近い締切。以前は「今日」の欄に予定と一緒に入れていたが、「今日」は
 * カレンダーの選んだ日の予定にまとめたので (v1.31.6)、締切だけで1つの欄にする
 */
function DeadlinesSection({
  today,
  deadlines,
  onOpen,
}: {
  today: DateString;
  deadlines: UpcomingDeadline[];
  onOpen: (deadline: UpcomingDeadline) => void;
}) {
  if (deadlines.length === 0) return null;
  return (
    <section data-tour="deadlines">
      <GroupHeader>近い締切</GroupHeader>
      <ul className={groupClass}>
        {deadlines.slice(0, DEADLINES_VISIBLE).map((deadline) => (
          <DeadlineRow key={deadline.id} deadline={deadline} today={today} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  );
}

/** 締切の欄の1行を、カレンダーの詳細の窓で開ける形にする */
function deadlineEvent(deadline: UpcomingDeadline): MyEvent {
  return {
    kind: "deadline",
    sourceId: deadline.id,
    sourceIds: [deadline.id],
    date: deadline.dueDate,
    startTime: "00:00",
    endTime: "24:00",
    title: `締切: ${deadline.title}`,
    location: "",
    numberId: null,
    genreCode: null,
    allDay: true,
    url: deadline.url,
    important: deadline.important,
    dueTime: deadline.dueTime,
    note: deadline.note ?? null,
  };
}

function DeadlineRow({
  deadline,
  today,
  onOpen,
}: {
  deadline: UpcomingDeadline;
  today: DateString;
  onOpen: (deadline: UpcomingDeadline) => void;
}) {
  const days = daysBetween(today, deadline.dueDate);
  const inner = (
    <>
      {/* 予定の一覧と同じ並び (v1.50): 左に残りの日数 → 名前と期限 */}
      <span
        className={`w-[52px] shrink-0 whitespace-nowrap text-right text-[14px] leading-[20px] tabular-nums ${
          days <= 1 ? "font-semibold text-[var(--danger-solid)]" : "text-[var(--muted)]"
        }`}
      >
        {days === 0 ? "今日" : days === 1 ? "明日" : `${days}日後`}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[16px] font-semibold leading-[20px]">
          {deadline.important ? <ImportantBadge /> : null}
          <span className="truncate">{deadline.title}</span>
        </span>
        <span className="block text-[14px] leading-[20px] text-[var(--muted)] tabular-nums">
          {formatDateLabel(deadline.dueDate)}
          {deadline.dueTime ? ` ${deadline.dueTime}まで` : ""}
        </span>
      </span>
      <span aria-hidden className="self-center shrink-0 text-[17px] text-[var(--muted)]">›</span>
    </>
  );
  return (
    <li>
      {/*
        サイトの中 (日程調整など) は同じ画面で開く。それ以外は**詳細を開く** (v1.35)。
        メモ (金額・払い方など) とリンクは詳細に出す。以前はリンクの無い集金などは
        押せず、中身を見る手段が無かった
      */}
      {deadline.url?.startsWith("/") ? (
        <Link href={deadline.url} className="flex min-h-[56px] items-stretch gap-2.5 px-4 py-2">
          {inner}
        </Link>
      ) : (
        <button
          type="button"
          onClick={() => onOpen(deadline)}
          className="flex min-h-[56px] w-full items-stretch gap-2.5 px-4 py-2 text-left active:bg-[var(--fill)]"
        >
          {inner}
        </button>
      )}
    </li>
  );
}

function daysBetween(from: DateString, to: DateString): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

// ---------- 今日空いている部屋 (§6.7.13 / v1.58) ----------

function FreeRoomsToday({
  blocks,
  onClaim,
}: {
  blocks: DayBlock[];
  onClaim: (slot: DayBlock, range: TimeRange) => void;
}) {
  const roomById = useRoomById();
  const [showAll, setShowAll] = useState(false);
  // サーバーとブラウザで時刻がずれるので、描画後に読む (ハイドレーション対策)
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    setNow(nowTimeInTokyo());
    const timer = window.setInterval(() => setNow(nowTimeInTokyo()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (now === null) return null;
  const nowMinutes = toMinutes(now);
  // 申請は10分単位なので、今から使うときの開始は今を10分単位に切り上げた時刻
  const nowStep = Math.ceil(nowMinutes / CLAIM_STEP_MINUTES) * CLAIM_STEP_MINUTES;

  const rows = blocks
    .filter((block) => block.status === "open")
    .flatMap((block) =>
      freeRanges(block, block.claims).flatMap((range) => {
        const start = Math.max(toMinutes(range.startTime), nowStep);
        if (toMinutes(range.endTime) <= start) return [];
        const rest = { startTime: fromMinutes(start), endTime: range.endTime };
        // 残りが短いもの (練習の合間など) は出さない (v1.91)
        if (!isListedFree(rest)) return [];
        return [
          {
            block,
            range: rest,
            current: toMinutes(range.startTime) <= nowMinutes,
          },
        ];
      }),
    )
    .sort((a, b) => a.range.startTime.localeCompare(b.range.startTime));

  if (rows.length === 0) return null;
  const shown = showAll ? rows : rows.slice(0, FREE_ROOMS_SHOWN);
  const rest = rows.length - shown.length;

  return (
    <section data-tour="free-rooms">
      <div className="flex items-baseline justify-between">
        <GroupHeader>今日空いている部屋</GroupHeader>
        <span className="pr-4 text-[13px] tabular-nums text-[var(--muted)]">
          {rows.length}件
        </span>
      </div>
      {/*
       * 2列のタイル (v1.65)。チップを横に流すと、部屋が多い日に名前と時刻の
       * 位置が行ごとにずれて読みにくかった。押すと申請シート
       */}
      <ul className="grid grid-cols-2 gap-2">
        {shown.map(({ block, range, current }, index) => {
          const name = roomById.get(block.roomId)?.name ?? "?";
          return (
            <li
              key={`${block.id}-${range.startTime}`}
              className={index >= FREE_ROOMS_SHOWN ? "rise-in" : undefined}
            >
              <button
                type="button"
                onClick={() => onClaim(block, range)}
                aria-label={`${name} ${range.startTime}〜${range.endTime} の空き`}
                className="flex min-h-[60px] w-full items-center gap-2 rounded-2xl bg-[var(--cell)] py-2.5 pl-3.5 pr-2.5 text-left transition-transform duration-200 active:scale-[0.97]"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    {current ? (
                      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-[#34c759]" />
                    ) : null}
                    <span className="truncate text-[16px] font-semibold">{name}</span>
                  </span>
                  <span className="block text-[13px] tabular-nums text-[var(--muted)]">
                    {current ? `いま〜${range.endTime}` : `${range.startTime}〜${range.endTime}`}
                  </span>
                </span>
                <span
                  aria-hidden
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--fill)] text-[var(--tint)]"
                >
                  <svg viewBox="0 0 14 14" width="12" height="12">
                    <path d="M7 1.5v11M1.5 7h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {rest > 0 ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="mt-1 flex min-h-11 w-full items-center justify-between px-1 text-[15px] font-medium text-[var(--tint)]"
        >
          ほか{rest}件も見る
          <span aria-hidden>›</span>
        </button>
      ) : null}
    </section>
  );
}

/** 今日空いている部屋を最初に出す数。2列 × 3段 */
const FREE_ROOMS_SHOWN = 6;

// ---------- 鍵まわりの入口 ----------

/**
 * 鍵の入口 (v1.42)。「練習場所」と「部室の鍵」の2枚を横に並べる。
 * 押すと鍵と連絡の画面のそれぞれの欄へ移る
 */
function KeysEntry({ summary, href }: { summary: KeysSummary; href: string }) {
  const tile =
    "flex min-w-0 flex-col gap-1.5 rounded-2xl bg-[var(--cell)] px-4 py-3.5 active:opacity-70";
  return (
    <div className="grid grid-cols-2 gap-2" data-tour="room-board">
      <Link href={`${href}/room`} prefetch className={tile}>
        <span className="flex items-center gap-1.5 text-[13px] text-[var(--muted)]">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 21h18M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M14 12h.01" />
          </svg>
          練習場所
        </span>
        <span className="flex items-baseline gap-1">
          <span
            className={`text-[26px] font-bold leading-none tabular-nums ${
              summary.unlocked > 0 ? "text-[#34c759]" : ""
            }`}
          >
            {summary.unlocked}
          </span>
          <span className="text-[14px] font-semibold">部屋 開錠</span>
        </span>
      </Link>
      <Link href={`${href}/club-key`} prefetch className={tile}>
        <span className="flex items-center gap-1.5 text-[13px] text-[var(--muted)]">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="7.5" cy="15.5" r="4.5" />
            <path d="M10.7 12.3L20 3M16 7l3 3M14 9l2 2" />
          </svg>
          部室の鍵
        </span>
        <span className="truncate text-[16px] font-semibold leading-tight">
          {summary.holder ?? "未登録"}
        </span>
      </Link>
    </div>
  );
}

/** 運営の画面への入口 (折衝・3役・オーガナイザーだけ。SPEC §6.7.13 / v1.43) */
function StaffEntry({ href }: { href: string }) {
  return (
    <Link
      href={href}
      prefetch
      className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--cell)] px-4 py-3.5 active:opacity-70"
    >
      <span className="flex items-center gap-2 text-[16px] font-semibold">
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-[var(--muted)]"
          aria-hidden
        >
          <path d="M4 6h16M4 12h16M4 18h10" />
          <circle cx="18" cy="18" r="2.5" />
        </svg>
        運営
      </span>
      <span aria-hidden className="text-[18px] text-[var(--muted)]">›</span>
    </Link>
  );
}

// ---------- カレンダーの見出し・週の帯 ----------

function CalendarHeader({
  selectedDate,
  today,
  monthOpen,
  onToday,
  onToggleMonth,
  viewSwitch,
  filterButton,
}: {
  selectedDate: DateString;
  today: DateString;
  monthOpen: boolean;
  onToday: () => void;
  onToggleMonth: () => void;
  viewSwitch: React.ReactNode;
  filterButton: React.ReactNode;
}) {
  /*
   * **1行にまとめる** (v1.31.7)。以前は「年月」の行と「選んだ日 + 一覧/時間/部屋」の
   * 行が分かれていて、週の帯と予定の間が空いていた。年月は月表示の中に出す。
   * どれも高さ 36px 以上 (押しやすさ)
   */
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onToggleMonth}
        aria-expanded={monthOpen}
        aria-label={monthOpen ? "週の表示に戻す" : "月の表示に広げる"}
        // 丸いボタンにして、日付ごと押せると分かるように (v1.31.9。⌄ だけを狙うと
        // 押しにくかった)。押すと月表示に広がる
        className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[var(--fill)] pl-3 pr-2.5 text-[17px] font-bold tabular-nums active:opacity-60"
      >
        {formatDateLabel(selectedDate)}
        <svg
          viewBox="0 0 14 8"
          width="13"
          height="8"
          aria-hidden
          className={`text-[var(--tint)] transition-transform duration-300 ${
            monthOpen ? "rotate-180" : ""
          }`}
        >
          <path
            d="M1 1l6 6 6-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </button>
      {selectedDate !== today ? (
        <button
          type="button"
          onClick={onToday}
          className="h-10 shrink-0 rounded-full bg-[var(--fill)] px-2.5 text-[14px] font-semibold text-[var(--tint)]"
        >
          今日
        </button>
      ) : null}
      <div className="ml-auto flex min-w-0 items-center gap-1.5">
        <div className="min-w-0 flex-1">{viewSwitch}</div>
        {filterButton}
      </div>
    </div>
  );
}

/** 高さをなめらかに伸び縮みさせる箱 (grid-template-rows 0fr ↔ 1fr) */
function Collapse({
  open,
  animated = true,
  children,
}: {
  open: boolean;
  /** false の間は動かさずに切り替える (端末の記憶を当てはめるとき) */
  animated?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`grid ${
        animated
          ? "transition-[grid-template-rows,opacity] duration-[320ms] ease-[var(--ease-smooth)]"
          : ""
      }`}
      style={{ gridTemplateRows: open ? "1fr" : "0fr", opacity: open ? 1 : 0 }}
      aria-hidden={!open}
      inert={!open}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

/**
 * 1週間の帯 (§6.7.13)。読み込んだ範囲の週を横に並べ、スナップで1週ずつ止める。
 *
 * 滑らせて週が変わったら、**同じ曜日の日**を選び直す (iPhone のカレンダーと同じ)。
 * 範囲の外の日を押したら、その日を中心にページごと読み直す。
 */
function WeekStrip({
  rangeStart,
  rangeEnd,
  selectedDate,
  today,
  eventsByDate,
  onSelect,
  todayColor,
}: {
  rangeStart: DateString;
  rangeEnd: DateString;
  selectedDate: DateString;
  today: DateString;
  eventsByDate: Map<DateString, MyEvent[]>;
  onSelect: (date: DateString) => void;
  /** 今日の丸の色 (1ジャンの色。v1.65) */
  todayColor?: { bg: string; fg: string };
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const weeks = useMemo(() => {
    const first = addDays(rangeStart, -getWeekday(rangeStart));
    const list: DateString[][] = [];
    for (let start = first; start <= rangeEnd; start = addDays(start, 7)) {
      list.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
    }
    return list;
  }, [rangeStart, rangeEnd]);

  const selectedWeek = Math.max(
    0,
    weeks.findIndex((week) => week.includes(selectedDate)),
  );
  /** 指で滑らせて週を変えた直後は、位置合わせのスクロールをしない (二重に動くため) */
  const fromSwipe = useRef(false);
  const firstScroll = useRef(true);

  // 選んだ日の週へ合わせる。最初は一瞬で、その後 (月表示から選んだときなど) はなめらかに
  useLayoutEffect(() => {
    const el = scroller.current;
    // 幅がまだ無いとき (画面の切り替えの途中など) は合わせられない。幅が付いたら下の監視で合わせる
    if (!el || el.clientWidth === 0) return;
    if (fromSwipe.current) {
      fromSwipe.current = false;
      return;
    }
    const left = selectedWeek * el.clientWidth;
    if (Math.abs(el.scrollLeft - left) < 2) return;
    el.scrollTo({ left, behavior: firstScroll.current ? "instant" : "smooth" });
    firstScroll.current = false;
  }, [selectedWeek]);

  // 帯の幅が変わったら (画面の回転・幅0からの表示など)、選んでいる週に合わせ直す (v1.69)。
  // 幅0のまま描かれると最初の週 (読み込んだ範囲の頭) のまま残っていた
  const selectedWeekRef = useRef(selectedWeek);
  useEffect(() => {
    selectedWeekRef.current = selectedWeek;
  }, [selectedWeek]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let lastWidth = el.clientWidth;
    const observer = new ResizeObserver(() => {
      const width = el.clientWidth;
      if (width === lastWidth) return;
      lastWidth = width;
      if (width === 0) return;
      el.scrollTo({ left: selectedWeekRef.current * width, behavior: "instant" });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /**
   * 指 (またはトラックパッド) で動かしたときだけ、週の変化を「日を選び直した」と読む。
   * ブラウザがスクロール位置を復元したときや、画面の幅が変わったときの位置のずれで
   * 選んだ日まで変わってしまわないようにするため
   */
  const touched = useRef(false);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let timer = 0;
    function settle() {
      if (!touched.current) return;
      touched.current = false;
      if (el!.clientWidth === 0) return;
      const index = Math.round(el!.scrollLeft / el!.clientWidth);
      if (index === selectedWeek || !weeks[index]) return;
      fromSwipe.current = true;
      onSelect(weeks[index][getWeekday(selectedDate)]);
    }
    function onScroll() {
      window.clearTimeout(timer);
      // scrollend が無いブラウザもあるので、止まってから少し待って判定する
      timer = window.setTimeout(settle, 90);
    }
    function onTouch() {
      touched.current = true;
    }
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("pointerdown", onTouch, { passive: true });
    el.addEventListener("touchstart", onTouch, { passive: true });
    el.addEventListener("wheel", onTouch, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("pointerdown", onTouch);
      el.removeEventListener("touchstart", onTouch);
      el.removeEventListener("wheel", onTouch);
      window.clearTimeout(timer);
    };
  }, [weeks, selectedWeek, selectedDate, onSelect]);

  return (
    <div className="rounded-2xl bg-[var(--cell)] py-2">
      <div className="grid grid-cols-7 px-1 pb-1">
        {WEEKDAY_LABELS.map((label, i) => (
          <span
            key={label}
            className={`text-center text-[11px] ${
              i === 0
                ? "text-[var(--accent)]"
                : i === 6
                  ? "text-[var(--info)]"
                  : "text-[var(--muted)]"
            }`}
          >
            {label}
          </span>
        ))}
      </div>
      <div
        ref={scroller}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
        // 帯の中の横の動きはタブの切り替え (SwipeTabs) に渡さない
        data-no-swipe
      >
        {weeks.map((week) => (
          <div
            key={week[0]}
            className="grid w-full shrink-0 snap-start snap-always grid-cols-7 px-1"
          >
            {week.map((date) => {
              const isSelected = date === selectedDate;
              const isToday = date === today;
              const dayEvents = eventsByDate.get(date) ?? [];
              const outOfRange = date < rangeStart || date > rangeEnd;
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => onSelect(date)}
                  aria-current={isSelected ? "date" : undefined}
                  aria-label={`${formatDateLabel(date)} 予定${dayEvents.length}件`}
                  className={`flex flex-col items-center gap-1 py-1 ${
                    outOfRange ? "opacity-40" : ""
                  }`}
                >
                  <span
                    // 選んだときに作り直して、丸をふくらませる (v1.39)
                    key={isSelected ? "selected" : "plain"}
                    className={`grid h-9 w-9 place-items-center rounded-full text-[17px] tabular-nums transition-colors duration-200 ${
                      isSelected ? "select-pop " : ""
                    }${
                      isSelected
                        ? isToday
                          ? todayColor
                            ? "font-semibold"
                            : "bg-[var(--accent)] font-semibold text-white"
                          : "bg-[var(--primary)] font-semibold text-[var(--primary-fg)]"
                        : isToday
                          ? todayColor
                            ? "font-semibold"
                            : "font-semibold text-[var(--accent)]"
                          : ""
                    }`}
                    style={todayStyle(todayColor, isToday, isSelected)}
                  >
                    {parseDate(date).day}
                  </span>
                  {/*
                    点は色ごとに1つ。全部出す (v1.51.2。4つで止めていて、6ジャンルある日に
                    4つしか出なかった)。1行に5つまで、それより多ければ折り返す
                  */}
                  <span
                    className="flex min-h-1.5 flex-wrap justify-center gap-0.5"
                    // 点 6px × 5 + すき間 2px × 4。超えると隣の日まではみ出す
                    style={{ maxWidth: 38 }}
                  >
                    {[...new Set(dayEvents.map((event) => eventColor(event).bg))].map((bg) => (
                      <span
                        key={bg}
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: bg }}
                      />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- 絞り込み (§6.7.13) ----------

function FilterButton({
  filter,
  otherGenres,
  myGenres,
  myNumbers,
  otherNumbers,
  onChange,
  compact = false,
}: {
  filter: Filter;
  otherGenres: string[];
  /** 自分のジャンル (1ジャン・2/3ジャン)。常に出るので、オンのまま押せないスイッチで並べる (v1.51.2) */
  myGenres: string[];
  /** 自分が出ているナンバー。ジャンルと同じく常に出る (v1.68) */
  myNumbers: { id: string; name: string }[];
  /** 3役だけ。参加していない進行中のナンバー (v1.68) */
  otherNumbers: { id: string; name: string }[];
  onChange: (filter: Filter) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // 「自分の予定」と「ほかのナンバーの練習」は畳める (v1.69。Haru「自分の予定は折りたためるようにして」)。
  // 自分の予定は切り替えられない行なので、最初は畳んでおく。開け閉めは端末に残す
  const [mineOpen, setMineOpen] = useStoredOpen(FILTER_MINE_OPEN_KEY);
  const [numbersOpen, setNumbersOpen] = useStoredOpen(FILTER_NUMBERS_OPEN_KEY);
  const pickedNumbers = (filter.numbers ?? []).filter((id) => otherNumbers.some((n) => n.id === id));
  const mineCount = myGenres.length + myNumbers.length;
  const added =
    filter.genres.length + (filter.free ? 1 : 0) + (filter.claims ? 1 : 0) + pickedNumbers.length;

  function toggleNumber(id: string, on: boolean) {
    onChange({
      ...filter,
      numbers: on ? [...pickedNumbers, id] : pickedNumbers.filter((n) => n !== id),
    });
  }

  function toggleGenre(code: string, on: boolean) {
    onChange({
      ...filter,
      genres: on ? [...filter.genres, code] : filter.genres.filter((g) => g !== code),
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={added > 0 ? `表示するもの(${added}つ追加中)` : "表示するもの(自分の予定だけ)"}
        className={`flex h-10 shrink-0 items-center gap-1 rounded-full ${compact ? "px-2.5" : "px-3"} text-[14px] font-semibold ${
          added > 0 ? "bg-[var(--tint-solid)] text-white" : "bg-[var(--fill)] text-[var(--tint)]"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        {/* 見出しの1行に収めるため短く (v1.31.7)。足しているときは色と数で分かる */}
        {compact ? (added > 0 ? `+${added}` : null) : added > 0 ? `表示 +${added}` : "表示"}
      </button>

      {open ? (
        <Sheet
          title="表示するもの"
          onClose={() => setOpen(false)}
          footer={
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onChange(DEFAULT_FILTER)}
                className={fillButtonClass}
              >
                自分の予定だけ
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    genres: [...otherGenres],
                    free: true,
                    claims: true,
                    numbers: otherNumbers.map((n) => n.id),
                  })
                }
                className={primaryButtonClass}
              >
                全部表示
              </button>
            </div>
          }
        >
          <div className="space-y-5">
            <ul className={groupClass}>
              <li>
                <DisclosureRow
                  open={mineOpen}
                  onToggle={() => setMineOpen(!mineOpen)}
                  title="自分の予定"
                  detail={mineOpen || mineCount === 0 ? "常に表示" : `${mineCount}件 常に表示`}
                />
              </li>
              {/* 自分のジャンル (v1.51.2)。ほかのジャンルと同じ形で並べ、切り替えられないことはスイッチで示す */}
              {mineOpen ? myGenres.map((code) => (
                <li key={code} className="flex min-h-[48px] items-center justify-between gap-3 px-4">
                  <span className="flex items-center gap-2 text-[17px]">
                    <span
                      aria-hidden
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: GENRE_COLORS[code as GenreCode]?.bg }}
                    />
                    {code}
                  </span>
                  <Switch label={`${code}は自分のジャンルなので常に表示`} checked disabled onChange={() => {}} />
                </li>
              )) : null}
              {/* 自分が出ているナンバー (v1.68)。ジャンルと同じく常に出る */}
              {mineOpen ? myNumbers.map((number) => (
                <li key={number.id} className="flex min-h-[48px] items-center justify-between gap-3 px-4">
                  <span className="flex min-w-0 items-center gap-2 text-[17px]">
                    <span
                      aria-hidden
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: numberColor(number.id).bg }}
                    />
                    <span className="truncate">{number.name}</span>
                  </span>
                  <Switch
                    label={`${number.name}は自分が出ているナンバーなので常に表示`}
                    checked
                    disabled
                    onChange={() => {}}
                  />
                </li>
              )) : null}
              <li className="flex min-h-[48px] items-center justify-between gap-3 px-4">
                <span className="flex items-center gap-2 text-[17px]">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#34c759]" />
                  空き(申請できる時間)
                </span>
                <Switch
                  label="空きを表示"
                  checked={filter.free}
                  onChange={(free) => onChange({ ...filter, free })}
                />
              </li>
              <li className="flex min-h-[48px] items-center justify-between gap-3 px-4">
                <span className="flex items-center gap-2 text-[17px]">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: SLOT_CLAIMED_COLOR.bg }} />
                  ほかの空き申請
                </span>
                <Switch
                  label="ほかの空き申請を表示"
                  checked={Boolean(filter.claims)}
                  onChange={(claims) => onChange({ ...filter, claims })}
                />
              </li>
            </ul>
            <div>
              <GroupHeader>ほかのジャンルの公式練</GroupHeader>
              <ul className={groupClass}>
                {otherGenres.map((code) => (
                  <li
                    key={code}
                    className="flex min-h-[48px] items-center justify-between gap-3 px-4"
                  >
                    <span className="flex items-center gap-2 text-[17px]">
                      <span
                        aria-hidden
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: GENRE_COLORS[code as GenreCode]?.bg }}
                      />
                      {code}
                    </span>
                    <Switch
                      label={`${code}を表示`}
                      checked={filter.genres.includes(code)}
                      onChange={(on) => toggleGenre(code, on)}
                    />
                  </li>
                ))}
              </ul>
            </div>
            {/*
              3役だけ (v1.68)。参加していないナンバーの練習を選んで足す。
              一般の部員には出さない (サーバーが3役にだけ otherNumbers を渡す)。畳める (v1.69)
            */}
            {otherNumbers.length > 0 ? (
              <div>
                <ul className={groupClass}>
                  <li>
                    <DisclosureRow
                      open={numbersOpen}
                      onToggle={() => setNumbersOpen(!numbersOpen)}
                      title="ほかのナンバーの練習"
                      detail={`${pickedNumbers.length}/${otherNumbers.length} 表示`}
                    />
                  </li>
                  {numbersOpen ? otherNumbers.map((number) => (
                    <li key={number.id} className="flex min-h-[48px] items-center justify-between gap-3 px-4">
                      <span className="flex min-w-0 items-center gap-2 text-[17px]">
                        <span
                          aria-hidden
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: numberColor(number.id).bg }}
                        />
                        <span className="truncate">{number.name}</span>
                      </span>
                      <Switch
                        label={`${number.name}の練習を表示`}
                        checked={pickedNumbers.includes(number.id)}
                        onChange={(on) => toggleNumber(number.id, on)}
                      />
                    </li>
                  )) : null}
                </ul>
              </div>
            ) : null}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}

const FILTER_MINE_OPEN_KEY = "calendar-filter-mine-open";
const FILTER_NUMBERS_OPEN_KEY = "calendar-filter-numbers-open";

/** 開け閉めを端末に残す。最初は畳む (サーバーの描画とそろえるため、記憶は描いたあとで読む) */
function useStoredOpen(key: string): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(key) === "1") setOpen(true);
    } catch {}
  }, [key]);
  function change(next: boolean) {
    setOpen(next);
    try {
      localStorage.setItem(key, next ? "1" : "0");
    } catch {}
  }
  return [open, change];
}

/** まとまりの頭の行。押すと中の行を開け閉めする (v1.69) */
function DisclosureRow({
  open,
  onToggle,
  title,
  detail,
}: {
  open: boolean;
  onToggle: () => void;
  title: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 text-left"
    >
      <span className="text-[17px]">{title}</span>
      <span className="flex shrink-0 items-center gap-2 text-[15px] text-[var(--muted)]">
        {detail}
        <svg
          viewBox="0 0 12 8"
          width="12"
          height="8"
          aria-hidden
          className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        >
          <path
            d="M1 1.5l5 5 5-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </button>
  );
}

// ---------- 選んだ日の予定 ----------

interface Row {
  key: string;
  startTime: string;
  endTime: string;
  wholeDay: boolean;
  title: string;
  subtitle: string;
  color: { bg: string; fg: string };
  pale: boolean;
  /** 時間表で右の列に置く (他ジャンルの練習と空き。v1.50.4 で薄さと分けた) */
  side?: boolean;
  /** 時間表の細い列で使う短い見出し (v1.50.4。「JAZZ 公式練」→「JAZZ」) */
  shortTitle?: string;
  important?: boolean;
  /** 今日の終わった予定。薄く出す (v1.31.6) */
  ended?: boolean;
  /** 「空き」。時間表の折りたたみの判断に使わない (DayTimeline の filler) */
  filler?: boolean;
  onClick?: () => void;
}

/**
 * 選んだ日の予定。**一覧**と**時間表**で同じ行を使う。
 * 自分の予定は上 (時間表では左の広い列)、絞り込みで足した他ジャンルの練習と空きは下 (右の列)。
 * 薄くするのは空きだけ (v1.50.4)。
 */
function DayContent({
  date,
  today,
  mine,
  blocks,
  filter,
  mySlotIds,
  otherNumbers = [],
  onOpenNumber,
  onSelect,
  onClaim,
  onShowRooms,
}: {
  date: DateString;
  today: DateString;
  mine: Entry[];
  blocks: DayBlock[];
  filter: Filter;
  mySlotIds: Set<string>;
  /** 3役が足した、参加していないナンバーの練習 (この日のぶん。v1.68) */
  otherNumbers?: Entry[];
  onOpenNumber?: (numberId: string) => void;
  onSelect: (event: MyEvent) => void;
  onClaim: (slot: DayBlock, range: TimeRange) => void;
  onShowRooms: () => void;
}) {
  const roomById = useRoomById();
  // 今日を選んでいるときは、終わった予定を後ろへ回して薄くする (v1.31.6。
  // 以前の「今日」の欄の動き)。サーバーとずれないよう描画後に読む
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    if (date !== today) return;
    setNow(nowTimeInTokyo());
    const timer = window.setInterval(() => setNow(nowTimeInTokyo()), 60_000);
    return () => window.clearInterval(timer);
  }, [date, today]);
  const ended = (entry: Entry) =>
    date === today && now !== null && !isWholeDayEntry(entry) && entry.endTime <= now;
  const ordered = [...mine.filter((e) => !ended(e)), ...mine.filter(ended)];

  const mineRows: Row[] = ordered.map((entry) => {
    const event = entry.event;
    const note = event.lastDate
      ? multiDayNote(event, date)
      : spanNote(entry.part, event.startTime, event.endTime);
    const dueNote =
      event.kind === "deadline" ? (event.dueTime ? `${event.dueTime}まで` : "この日中") : null;
    return {
      key: `${event.kind}-${event.sourceId}-${entry.date}`,
      startTime: entry.startTime,
      endTime: entry.endTime,
      wholeDay: isWholeDayEntry(entry),
      title: event.title,
      subtitle: [event.location, note, dueNote].filter(Boolean).join(" · "),
      color: eventColor(event),
      pale: false,
      ended: ended(entry),
      important: event.important,
      onClick: () => onSelect(event),
    };
  });

  // ---- 絞り込みで足した他ジャンルの公式練 (同じ時間・同じジャンルは部屋をまとめる) ----
  // **そのジャンルの色で濃く出し、押すと出欠の窓を開く** (v1.50.4)。全ジャンルを足したとき、
  // 薄いと色で見分けられず、押しても何も起きなかった。自分の出欠のボタンは参加者にだけ出る
  const groups = new Map<string, { block: DayBlock; rooms: string[]; ids: string[] }>();
  for (const block of blocks) {
    if (block.status !== "genre" || mySlotIds.has(block.id)) continue;
    if (!block.genreCode || !filter.genres.includes(block.genreCode)) continue;
    const key = `${block.genreCode}|${block.startTime}|${block.endTime}`;
    const group = groups.get(key) ?? { block, rooms: [], ids: [] };
    group.rooms.push(roomById.get(block.roomId)?.name ?? "");
    group.ids.push(block.id);
    groups.set(key, group);
  }
  const otherRows: Row[] = [...groups.values()].map(({ block, rooms, ids }) => {
    const title = `${block.genreCode} 公式練`;
    const location = rooms.filter(Boolean).join("・");
    return {
      key: `other-${block.id}`,
      startTime: block.startTime,
      endTime: block.endTime,
      wholeDay: false,
      title,
      shortTitle: block.genreCode ?? title,
      subtitle: location,
      color: GENRE_COLORS[block.genreCode as GenreCode] ?? SLOT_OPEN_COLOR,
      pale: false,
      side: true,
      onClick: () =>
        onSelect({
          kind: "genre",
          sourceId: block.id,
          sourceIds: ids,
          date,
          startTime: block.startTime,
          endTime: block.endTime,
          title,
          location,
          numberId: null,
          genreCode: block.genreCode,
        }),
    };
  });

  // ---- 3役が足した、参加していないナンバーの練習 (v1.68)。押すとナンバーの画面 ----
  const otherNumberRows: Row[] = otherNumbers.map((entry) => {
    const event = entry.event;
    return {
      key: `other-number-${event.sourceId}-${entry.date}`,
      startTime: entry.startTime,
      endTime: entry.endTime,
      wholeDay: false,
      title: event.title,
      subtitle: [event.location, spanNote(entry.part, event.startTime, event.endTime)]
        .filter(Boolean)
        .join(" · "),
      color: event.numberId ? numberColor(event.numberId) : SLOT_CLAIMED_COLOR,
      pale: false,
      side: true,
      onClick: event.numberId && onOpenNumber ? () => onOpenNumber(event.numberId!) : undefined,
    };
  });

  // ---- 絞り込みで足したほかの空き申請 (v1.58) ----
  const myClaimIds = new Set(
    mine.filter((entry) => entry.event.kind === "claim").map((entry) => entry.event.sourceId),
  );
  const otherClaimRows: Row[] = [];
  if (filter.claims) {
    for (const block of blocks) {
      if (block.status !== "open") continue;
      const roomName = roomById.get(block.roomId)?.name ?? "";
      for (const claim of block.claims) {
        if (myClaimIds.has(claim.id)) continue;
        const label = claimDisplayLabel(claim);
        const title = claimTitle(claim);
        const color =
          claim.usageType === "genre" && claim.genreCode
            ? (GENRE_COLORS[claim.genreCode as GenreCode] ?? SLOT_CLAIMED_COLOR)
            : claim.usageType === "number" && !claim.numberMasked && claim.numberId
              ? numberColor(claim.numberId)
              : isEventClaim(claim.usageType)
                ? CIRCLE_EVENT_COLOR
                : SLOT_CLAIMED_COLOR;
        const note = claimVisibleNote(claim);
        otherClaimRows.push({
          key: `other-claim-${claim.id}`,
          startTime: claim.startTime,
          endTime: claim.endTime,
          wholeDay: false,
          title,
          shortTitle: label,
          subtitle: [roomName, claim.username].filter(Boolean).join(" · "),
          color,
          pale: false,
          side: true,
          onClick: () =>
            onSelect({
              kind: "claim",
              sourceId: claim.id,
              sourceIds: [claim.id],
              date,
              startTime: claim.startTime,
              endTime: claim.endTime,
              title,
              location: roomName,
              numberId: claim.numberMasked ? null : (claim.numberId ?? null),
              genreCode: claim.genreCode ?? null,
              genreId: claim.genreId ?? null,
              claimUsageType: claim.usageType,
              claimOwnerId: claim.userId,
              note,
            }),
        });
      }
    }
  }

  // ---- 空き (押すと申請) ----
  // 同じ時間の空きは部屋をまとめて1件にする (v1.50.4。部屋ごとに列が割れて潰れていた)。
  // 1部屋なら押すと申請、複数なら部屋の表示へ移って部屋を選ぶ
  const freeGroups = new Map<string, { block: DayBlock; range: TimeRange; rooms: string[] }>();
  if (filter.free) {
    for (const block of blocks) {
      if (block.status !== "open") continue;
      for (const range of freeRanges(block, block.claims).filter(isListedFree)) {
        const key = `${range.startTime}|${range.endTime}`;
        const group = freeGroups.get(key) ?? { block, range, rooms: [] };
        group.rooms.push(roomById.get(block.roomId)?.name ?? "");
        freeGroups.set(key, group);
      }
    }
  }
  const freeRows: Row[] = [...freeGroups.values()].map(({ block, range, rooms }) => ({
    key: `free-${block.id}-${range.startTime}`,
    startTime: range.startTime,
    endTime: range.endTime,
    wholeDay: false,
    title: rooms.length > 1 ? `空き ${rooms.length}部屋` : "空き",
    subtitle: rooms.filter(Boolean).join("・"),
    color: { bg: "rgba(52, 199, 89, 0.35)", fg: "var(--foreground)" },
    pale: true,
    side: true,
    filler: true,
    onClick: () => (rooms.length > 1 ? onShowRooms() : onClaim(block, range)),
  }));

  const others = [...otherRows, ...otherNumberRows, ...otherClaimRows, ...freeRows].sort((a, b) =>
    a.startTime.localeCompare(b.startTime),
  );

  if (mineRows.length === 0 && others.length === 0) {
    return (
      <div className={`${groupClass} px-4 py-4 text-center text-[15px] text-[var(--muted)]`}>
        <p>予定はありません</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {mineRows.length > 0 ? (
        <ul className={groupClass}>
          {/* 折りたたまずに全部出す (v1.31.11。1日の予定は多くても数件) */}
          {mineRows.map((row) => (
            <ListRow key={row.key} row={row} />
          ))}
        </ul>
      ) : (
        <div className={`${groupClass} px-4 py-3 text-[15px] text-[var(--muted)]`}>
          <p>自分の予定はありません</p>
        </div>
      )}
      {others.length > 0 ? (
        <div>
          <GroupHeader>ほかの練習・空き</GroupHeader>
          <ul className={groupClass}>
            {others.map((row) => (
              <ListRow key={row.key} row={row} />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 部屋の表に描けない予定 (v1.88)。イベント・締切 (サークル全体のもの、終日や複数日も)、
 * ナンバー練 (場所は自由に書く)、スタ練 (学外のスタジオ)。
 * 部屋で申請したナンバー練は表に同じナンバーのコマが出るので、ここでは重ねて出さない
 */
function outsideRoomEntries(entries: Entry[], blocks: DayBlock[]): Entry[] {
  const claimedNumbers = new Set(
    blocks.flatMap((block) =>
      block.claims
        .filter((claim) => claim.usageType === "number" && claim.numberId)
        .map((claim) => `${claim.numberId}|${claim.startTime}|${claim.endTime}`),
    ),
  );
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const event = entry.event;
    if (event.kind !== "event" && event.kind !== "deadline" && event.kind !== "number" && event.kind !== "studio") {
      return false;
    }
    if (
      event.kind === "number" &&
      claimedNumbers.has(`${event.numberId}|${entry.startTime}|${entry.endTime}`)
    ) {
      return false;
    }
    const key = `${event.kind}-${event.sourceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function hasOutsideRoomEntries(entries: Entry[], blocks: DayBlock[]): boolean {
  return outsideRoomEntries(entries, blocks).length > 0;
}

function OutsideRoomsList({
  date,
  entries,
  otherNumbers,
  blocks,
  onSelect,
  onOpenNumber,
}: {
  date: DateString;
  entries: Entry[];
  /** 3役が足した、参加していないナンバーの練習。押すと一覧と同じくナンバーの画面へ */
  otherNumbers: Entry[];
  blocks: DayBlock[];
  onSelect: (event: MyEvent) => void;
  onOpenNumber: (numberId: string) => void;
}) {
  const others = new Set(otherNumbers);
  const list = sortEntries(outsideRoomEntries([...entries, ...otherNumbers], blocks));
  if (list.length === 0) return null;
  const rows: Row[] = list.map((entry) => {
    const event = entry.event;
    const note = event.lastDate
      ? multiDayNote(event, date)
      : spanNote(entry.part, event.startTime, event.endTime);
    const dueNote =
      event.kind === "deadline" ? (event.dueTime ? `${event.dueTime}まで` : "この日中") : null;
    return {
      key: `${event.kind}-${event.sourceId}-${entry.date}`,
      startTime: entry.startTime,
      endTime: entry.endTime,
      wholeDay: isWholeDayEntry(entry),
      title: event.title,
      subtitle: [event.location, note, dueNote].filter(Boolean).join(" · "),
      color: eventColor(event),
      pale: false,
      important: event.important,
      onClick:
        others.has(entry) && event.numberId
          ? () => onOpenNumber(event.numberId!)
          : () => onSelect(event),
    };
  });
  return (
    <ul className={`${groupClass} mb-3`}>
      {rows.map((row) => (
        <ListRow key={row.key} row={row} />
      ))}
    </ul>
  );
}

function multiDayNote(event: MyEvent, date: DateString): string {
  const days = `${formatDateLabel(event.date)}〜${formatDateLabel(event.lastDate!)}`;
  return date === event.date ? days : `${days}の続き`;
}

function ListRow({ row }: { row: Row }) {
  // 一覧の並び (v1.50): 時刻 → 色の丸と予定の名前・場所
  const content = (
    <>
      <span className="flex w-[46px] shrink-0 flex-col items-end text-[14px] leading-[20px] tabular-nums">
        {row.wholeDay ? (
          <span>終日</span>
        ) : (
          <>
            <span>{row.startTime}</span>
            <span className="text-[var(--muted)]">{row.endTime}</span>
          </>
        )}
      </span>
      {/* 予定の色は丸で示す (v1.50.1)。名前と場所の2行の真ん中に置く (v1.50.4) */}
      <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color.bg }} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[16px] font-semibold leading-[20px]">
          {row.important ? <ImportantBadge /> : null}
          <span className="truncate">{row.title}</span>
        </span>
        {row.subtitle ? (
          <span className="block truncate text-[14px] leading-[20px] text-[var(--muted)]">{row.subtitle}</span>
        ) : null}
      </span>
    </>
  );
  const className = `flex w-full min-h-[60px] items-center gap-3 px-4 py-2.5 text-left ${
    row.pale ? "opacity-55" : row.ended ? "opacity-50" : ""
  }`;
  return (
    <li>
      {row.onClick ? (
        <button type="button" onClick={row.onClick} className={className}>
          {content}
        </button>
      ) : (
        <div className={className}>{content}</div>
      )}
    </li>
  );
}

// ---------- イベント・締切の詳細 ----------

function EventDetailSheet({
  event,
  today,
  currentUserId,
  onClose,
}: {
  event: MyEvent;
  today: DateString;
  currentUserId: string;
  onClose: () => void;
}) {
  const days = event.lastDate
    ? `${formatDateLabel(event.date)}〜${formatDateLabel(event.lastDate)}`
    : formatDateLabel(event.date);
  const time =
    event.kind === "deadline"
      ? event.dueTime
        ? `${event.dueTime}まで`
        : "この日中"
      : event.allDay
        ? "終日"
        : `${event.startTime}〜${event.endTime}`;

  // 画面の中央の窓 (v1.83。Haru「画面中央に情報を表示して、外側をタップしたら消えるようにしたい」)
  return (
    <CenterCard
      label={event.kind === "deadline" ? "締切" : "イベント"}
      title={
        <span className="flex items-center gap-2">
          {event.important ? <ImportantBadge /> : null}
          {event.title.replace(/^締切: /, "")}
        </span>
      }
      onClose={onClose}
    >
      <div className="mt-3 space-y-3">
        <dl className={`${groupClass} text-[16px]`}>
          <div className="flex justify-between gap-3 px-4 py-2.5">
            <dt className="text-[var(--muted)]">
              {event.kind === "deadline" ? "期限" : "日にち"}
            </dt>
            <dd className="text-right">
              {days} {time}
            </dd>
          </div>
          {event.location ? (
            <div className="flex justify-between gap-3 px-4 py-2.5">
              <dt className="text-[var(--muted)]">場所</dt>
              <dd className="text-right">{event.location}</dd>
            </div>
          ) : null}
          {event.note?.trim() ? (
            <div className="px-4 py-2.5">
              <dt className="text-[var(--muted)]">メモ</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words">{event.note.trim()}</dd>
            </div>
          ) : null}
        </dl>
        {event.url ? (
          <a
            href={event.url}
            target="_blank"
            rel="noopener noreferrer"
            className={primaryButtonClass}
          >
            リンクを開く
          </a>
        ) : null}
        {event.kind === "event" ? (
          <EventAnswers
            eventId={event.sourceId}
            currentUserId={currentUserId}
            closed={(event.lastDate ?? event.date) < today}
          />
        ) : null}
      </div>
    </CenterCard>
  );
}
