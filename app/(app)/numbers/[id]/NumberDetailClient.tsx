"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { AttendanceSheet } from "@/components/AttendanceSheet";
import { FilterMenu } from "@/components/FilterMenu";
import { LabelCalendar } from "@/components/LabelCalendar";
import { Sheet } from "@/components/Sheet";
import {
  ErrorMessage,
  GroupHeader,
  Segmented,
  buttonClass,
  destructiveButtonClass,
  inputClass,
  secondaryButtonClass,
  smallDestructiveButtonClass,
} from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import { GENRES, GENRE_BY_ID } from "@/lib/constants";
import { formatSpanRange, spansMidnight } from "@/lib/day-span";
import { dbErrorMessage } from "@/lib/error-message";
import { splitMemberName } from "@/lib/member-name";
import type { NumberInvite } from "@/lib/number-invites";
import { numberColor, performanceCountdown, practicesByDate } from "@/lib/numbers";
import { useCanWrite, useRole } from "@/lib/role";
import { createClient } from "@/lib/supabase/client";
import { showToast } from "@/lib/toast";
import {
  addMonths,
  finalizeTimeInput,
  formatDateLabel,
  normalizeTimeInput,
  startOfMonth,
  todayInTokyo,
} from "@/lib/time";

import { AttendanceTable } from "./AttendanceTable";
import { InviteSheet } from "./InviteSheet";

/**
 * ナンバー詳細 (SPEC.md §6.3 / §6.7.12 / v1.56)
 *
 * - ① メンバー → ② 練習予定 → ③ 出欠表 の3段階で状況を見渡せる
 * - 日程: メンバーは閲覧のみ。owner は追加/編集/削除
 * - メンバー: owner は名簿から追加/削除・招待リンク (v1.95)。メンバーは自分の脱退のみ
 * - 参加外の 3役(admin) は閲覧専用(「3役閲覧モード(参加外)」)
 *
 * 書き込みはすべて RLS 経由。`mod_nevents` と `ins_nmembers` が owner を、
 * `del_nmembers` が「owner または本人」を許可しているので、
 * 画面のボタンを隠すのは補助でしかない (SPEC §13.2)。
 */

interface NumberInfo {
  id: string;
  name: string;
  ownerId: string;
  /** 本番の日。undefined は 0038 が未適用で欄を出さない (v1.65) */
  performanceDate?: string | null;
}

interface Member {
  userId: string;
  username: string;
  generation: number;
  mainGenreId: number;
  isOb: boolean;
}

interface NumberEvent {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  place: string;
  note: string | null;
  source?: "event" | "claim";
  claimOwnerId?: string;
  claimOwnerName?: string | null;
}

export function NumberDetailClient({
  number,
  members,
  events,
  currentUserId,
  isAdmin = false,
  initialInvite,
  demo = false,
}: {
  number: NumberInfo;
  members: Member[];
  events: NumberEvent[];
  currentUserId: string;
  isAdmin?: boolean;
  /** 今の招待リンク (v1.95)。undefined は主催でないか 0044 が未適用で、ボタンを出さない */
  initialInvite?: NumberInvite | null;
  demo?: boolean;
}) {
  const canWrite = useCanWrite();
  const role = useRole();
  const isMember = members.some((m) => m.userId === currentUserId);
  // 空きの申請はメンバーなら主催でなくてもできる (RLS ins_claims と同じ。OB・閲覧のみは不可)
  const canClaim = isMember && canWrite && role !== "ob";
  // 主催でも、閲覧のみ (v1.30) になったら編集の操作は出さない。
  const isOwner = number.ownerId === currentUserId && canWrite;
  const adminReadOnly = isAdmin && !isMember && !isOwner;

  const [tab, setTab] = useState<"members" | "events" | "table">(
    isOwner && members.length <= 1 && events.length === 0 ? "members" : "events",
  );
  const [error, setError] = useState<string | null>(null);
  // タブを移っても、作ったリンクを覚えておく
  const [invite, setInvite] = useState(initialInvite);

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-3">
      {/* 見出し・主催・人数 (Figma C2 / v1.66) */}
      <div className="space-y-1 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 break-words text-[30px] font-bold leading-tight">{number.name}</h1>
          {adminReadOnly ? (
            <span className="rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--muted)]">
              3役閲覧モード(参加外)
            </span>
          ) : null}
        </div>
        <p className="flex flex-wrap items-center gap-x-1.5 text-[14px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-1">
            <CrownGlyph />
            <span className="sr-only">主催</span>
            {isOwner ? "あなた" : members.find((m) => m.userId === number.ownerId)?.username ?? "主催"}
          </span>
          <span aria-hidden>・</span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <PeopleGlyph />
            <span className="sr-only">メンバー</span>
            {members.length}人
          </span>
        </p>
      </div>

      <Segmented
        label="ナンバーの画面"
        size="large"
        value={tab}
        options={[
          { value: "events", label: "予定" },
          { value: "table", label: "出欠表" },
          { value: "members", label: "メンバー" },
        ]}
        onChange={(value) => {
          setError(null);
          setTab(value);
        }}
      />

      <ErrorMessage>{error}</ErrorMessage>

      {tab === "events" ? (
        <EventsTab
          numberId={number.id}
          performanceDate={number.performanceDate}
          color={numberColor(number.id).bg}
          numberName={number.name}
          events={events}
          isOwner={isOwner}
          canClaim={canClaim}
          readOnly={adminReadOnly}
          currentUserId={currentUserId}
          onError={setError}
        />
      ) : tab === "table" ? (
        <AttendanceTable events={events} members={members} />
      ) : (
        <MembersTab
          number={number}
          members={members}
          isOwner={isOwner}
          currentUserId={currentUserId}
          invite={invite}
          onInviteChange={setInvite}
          demo={demo}
          onError={setError}
        />
      )}

      {isOwner ? (
        <DeleteSection
          number={number}
          memberCount={members.length}
          eventCount={events.length}
          onError={setError}
        />
      ) : null}
    </main>
  );
}

/**
 * ナンバーの削除 (SPEC §6.3 / v1.10)
 *
 * メンバーと日程も cascade で消え、**メンバー全員の予定と購読icsから消える**。
 * 取り返しがつかないうえ影響が自分だけで済まないので、
 * confirm ではなく**名前の一致**を求める。
 */
function DeleteSection({
  number,
  memberCount,
  eventCount,
  onError,
}: {
  number: NumberInfo;
  memberCount: number;
  eventCount: number;
  onError: (message: string | null) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);

  async function remove() {
    setPending(true);
    onError(null);
    const supabase = createClient();
    const { error } = await supabase.from("numbers").delete().eq("id", number.id);
    setPending(false);
    if (error) {
      onError(dbErrorMessage("削除できませんでした", error));
      return;
    }
    router.push("/number-cal");
    router.refresh();
  }

  return (
    // 枠で囲まず、消すボタンだけを置く (v1.50。iOS の設定の「削除」と同じ)
    <section aria-label="ナンバーを削除" className="space-y-2 pt-2">
      {open ? (
        <>
          <p className="text-[14px] text-[var(--muted)]">
            メンバー{memberCount}人と日程{eventCount}件も一緒に消えます。
            <strong>メンバー全員の予定と購読カレンダーからも消えます。</strong>
            元に戻せません。
          </p>
          <p className="text-[14px] text-[var(--muted)]">
            続けるにはナンバー名「{number.name}」を入力してください
          </p>
          <input
            aria-label="確認のためナンバー名を入力"
            value={typed}
            disabled={pending}
            onChange={(e) => setTyped(e.target.value)}
            className={inputClass}
          />
          <button
            type="button"
            disabled={pending || typed.trim() !== number.name}
            onClick={remove}
            className="flex h-[50px] w-full items-center justify-center rounded-[14px] bg-[var(--danger-solid)] px-4 text-[17px] font-semibold text-white disabled:opacity-40"
          >
            完全に削除する
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setTyped("");
            }}
            className={secondaryButtonClass}
          >
            やめる
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={destructiveButtonClass}
        >
          このナンバーを削除する
        </button>
      )}
    </section>
  );
}

/** 日程一覧。owner だけが追加/編集/削除できる (SPEC §6.3「日程管理(ownerのみ)」) */
function EventsTab({
  numberId,
  performanceDate,
  color,
  numberName,
  events,
  isOwner,
  canClaim,
  readOnly,
  currentUserId,
  onError,
}: {
  numberId: string;
  /** 本番の日。undefined は 0038 が未適用で欄を出さない (v1.65) */
  performanceDate?: string | null;
  /** ナンバーの色 (行の丸) */
  color: string;
  /** 出欠管理窓の見出しに使う (v1.21) */
  numberName: string;
  events: NumberEvent[];
  isOwner: boolean;
  /** 空き時間から申請する入口を出す */
  canClaim: boolean;
  readOnly: boolean;
  currentUserId: string;
  onError: (message: string | null) => void;
}) {
  const router = useRouter();
  const canWrite = useCanWrite();
  const [editing, setEditing] = useState<NumberEvent | null>(null);
  const [creating, setCreating] = useState(false);
  /** 出欠管理窓を開いている予定 (v1.21)。日程の行から直接開ける */
  const [attending, setAttending] = useState<NumberEvent | null>(null);
  const [pending, setPending] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const today = todayInTokyo();

  async function remove(event: NumberEvent) {
    if (
      !await confirmAction(
        `${formatDateLabel(event.date)} ${formatSpanRange(event.startTime, event.endTime)} の予定を削除しますか?`,
      )
    ) {
      return false;
    }
    setPending(true);
    onError(null);
    const supabase = createClient();
    const { error } = await supabase
      .from("number_events")
      .delete()
      .eq("id", event.id);
    setPending(false);
    if (error) {
      onError(dbErrorMessage("削除できませんでした", error));
      return false;
    }
    router.refresh();
    return true;
  }

  async function removeClaim(event: NumberEvent) {
    if (
      !await confirmAction(
        `${formatDateLabel(event.date)} ${formatSpanRange(event.startTime, event.endTime)} の申請を取り消しますか?`,
      )
    ) {
      return;
    }
    setPending(true);
    onError(null);
    const supabase = createClient();
    const { error } = await supabase
      .from("claims")
      .delete()
      .eq("id", event.id);
    setPending(false);
    if (error) {
      onError(dbErrorMessage("取消できませんでした", error));
      return;
    }
    showToast("申請を取り消しました");
    router.refresh();
  }

  // Figma C2 (v1.66): 本番 → 月ごとの練習 (最後に「練習日を足す」) → 終わった練習
  const upcoming = events.filter((event) => event.date >= today);
  const past = events.filter((event) => event.date < today).reverse();
  const months: { key: string; label: string; events: NumberEvent[] }[] = [];
  for (const event of upcoming) {
    const key = event.date.slice(0, 7);
    let group = months.find((m) => m.key === key);
    if (!group) {
      group = { key, label: `${Number(event.date.slice(5, 7))}月の練習`, events: [] };
      months.push(group);
    }
    group.events.push(event);
  }

  const row = (event: NumberEvent, index: number, dim: boolean) => {
    const isClaim = event.source === "claim";
    return (
      <li key={event.id} className={`flex items-center pl-4 ${dim ? "opacity-60" : ""}`}>
        <span className="w-8 shrink-0 text-center leading-tight tabular-nums">
          <span className="block text-[11px] text-[var(--muted)]">{weekdayOf(event.date)}</span>
          <span className="block text-[20px] font-bold">{Number(event.date.slice(8, 10))}</span>
        </span>
        <span
          className={`flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-2 pl-3 pr-2 ${
            index > 0 ? "border-t border-[var(--separator)]" : ""
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onError(null);
              setAttending(event);
            }}
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
          >
            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-semibold tabular-nums">
                {formatSpanRange(event.startTime, event.endTime)}
              </span>
              <span className="block truncate text-[13px] text-[var(--muted)]">
                {[event.place || "場所未定", isClaim ? "申請中" : null, event.note].filter(Boolean).join(" ")}
              </span>
            </span>
            <span aria-hidden className="text-[18px] text-[var(--muted)]">›</span>
          </button>
          {isClaim ? (
            event.claimOwnerId === currentUserId && !readOnly && canWrite ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => removeClaim(event)}
                className={`${smallDestructiveButtonClass} shrink-0`}
              >
                申請取消
              </button>
            ) : null
          ) : isOwner ? (
            <button
              type="button"
              disabled={pending}
              aria-label={`${formatDateLabel(event.date)}の練習を直す`}
              onClick={() => {
                onError(null);
                setEditing(event);
              }}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[var(--muted)] active:bg-[var(--fill)]"
            >
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 20h4L19 9l-4-4L4 16v4z" />
                <path d="M13.5 6.5l4 4" />
              </svg>
            </button>
          ) : null}
        </span>
      </li>
    );
  };

  const freeRow = canClaim ? (
    <li className="pl-4">
      <Link
        href={`/numbers/${numberId}/free`}
        prefetch
        className="flex min-h-12 w-full items-center gap-3 border-t border-[var(--separator)] pr-4 text-[16px] text-[var(--tint)]"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
          <path d="M3.5 10h17M8 3v4M16 3v4M9 15l2.2 2.2L15.5 13" />
        </svg>
        <span className="flex-1">空き時間から申請する</span>
        <span aria-hidden className="text-[18px] text-[var(--muted)]">›</span>
      </Link>
    </li>
  ) : null;

  const addRow = isOwner ? (
    <li className="pl-4">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          onError(null);
          setCreating(true);
        }}
        className="flex min-h-12 w-full items-center gap-3 border-t border-[var(--separator)] pr-4 text-left text-[16px] text-[var(--tint)]"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M12 5v14M5 12h14" />
        </svg>
        練習日を足す
      </button>
    </li>
  ) : null;

  return (
    <div className="space-y-4">
      {performanceDate !== undefined ? (
        <div>
          <GroupHeader>本番</GroupHeader>
          <PerformanceDate
            numberId={numberId}
            date={performanceDate}
            today={today}
            editable={isOwner}
            onError={onError}
          />
        </div>
      ) : null}

      {months.length === 0 ? (
        <div>
          <GroupHeader>これからの練習</GroupHeader>
          <ul className="overflow-hidden rounded-2xl bg-[var(--cell)]">
            <li className="px-4 py-4 text-[15px] text-[var(--muted)]">
              {isOwner || canClaim ? "練習の予定はまだありません" : "練習の予定はまだありません。日程を変えられるのは主催だけです。"}
            </li>
            {freeRow}
            {addRow}
          </ul>
        </div>
      ) : (
        months.map((month, monthIndex) => (
          <div key={month.key}>
            <GroupHeader>{month.label}</GroupHeader>
            <ul className="overflow-hidden rounded-2xl bg-[var(--cell)]">
              {month.events.map((event, index) => row(event, index, false))}
              {monthIndex === months.length - 1 ? (
                <>
                  {freeRow}
                  {addRow}
                </>
              ) : null}
            </ul>
          </div>
        ))
      )}

      {past.length > 0 ? (
        <div className="space-y-2">
          <button
            type="button"
            aria-expanded={showPast}
            onClick={() => setShowPast((v) => !v)}
            className="flex min-h-12 w-full items-center gap-3 rounded-2xl bg-[var(--cell)] px-4 text-left text-[16px] active:opacity-70"
          >
            <span className="flex-1">終わった練習</span>
            <span className="text-[15px] text-[var(--muted)] tabular-nums">{past.length}</span>
            <span aria-hidden className={`text-[var(--muted)] transition-transform duration-300 ${showPast ? "rotate-90" : ""}`}>
              ›
            </span>
          </button>
          {showPast ? (
            <ul className="overflow-hidden rounded-2xl bg-[var(--cell)]">{past.map((event, index) => row(event, index, true))}</ul>
          ) : null}
        </div>
      ) : null}

      {creating || editing ? (
        <EventEditor
          numberId={numberId}
          initial={editing}
          events={events}
          today={today}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onDelete={
            editing
              ? async () => {
                  if (await remove(editing)) setEditing(null);
                }
              : undefined
          }
          onError={onError}
        />
      ) : null}

      {attending ? (
        <AttendanceSheet
          target={
            attending.source === "claim"
              ? {
                  kind: "claim",
                  id: attending.id,
                  usageType: "number",
                  numberId,
                  ownerId: attending.claimOwnerId,
                }
              : { kind: "numberEvent", id: attending.id }
          }
          title={attending.source === "claim" ? `${numberName}(空き申請)` : numberName}
          date={attending.date}
          startTime={attending.startTime}
          endTime={attending.endTime}
          location={attending.place}
          note={attending.note}
          currentUserId={currentUserId}
          onClose={() => setAttending(null)}
        />
      ) : null}
    </div>
  );
}

function EventEditor({
  numberId,
  initial,
  events,
  today,
  onClose,
  onDelete,
  onError,
}: {
  numberId: string;
  initial: NumberEvent | null;
  /** いまある練習。日付のカレンダーに出す */
  events: NumberEvent[];
  today: string;
  onClose: () => void;
  /** 直しているときだけ「この練習を削除」を出す (v1.66。行の削除ボタンをここへ移した) */
  onDelete?: () => void;
  onError: (message: string | null) => void;
}) {
  const router = useRouter();
  // 日付はカレンダーから選ぶ (数字を打たせない)。新規は選ばずに開き、選んだら閉じて1行に畳む。
  // 編集のときは今の値を見せる (何を直しているのか分からなくなるため)
  const [date, setDate] = useState(initial?.date ?? "");
  const [pickingDate, setPickingDate] = useState(!initial);
  const [month, setMonth] = useState(startOfMonth(initial?.date ?? today));
  const practiceMap = useMemo(() => practicesByDate(numberId, events), [numberId, events]);
  const [startTime, setStartTime] = useState(initial?.startTime ?? "");
  const [endTime, setEndTime] = useState(initial?.endTime ?? "");
  const [place, setPlace] = useState(initial?.place ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) &&
    // **終了が開始以前なら翌日まで** (v1.21)。23:00〜翌06:00 の夜通し練習を
    // 登録できるようにした。同じ時刻だけは通さない (0分か24時間か決まらない)
    startTime !== endTime &&
    place.trim().length > 0;

  async function save() {
    setPending(true);
    onError(null);
    const supabase = createClient();
    const payload = {
      date,
      start_time: startTime,
      end_time: endTime,
      place: place.trim(),
      note: note.trim() || null,
    };
    const { error } = initial
      ? await supabase.from("number_events").update(payload).eq("id", initial.id)
      : await supabase
          .from("number_events")
          .insert({ ...payload, number_id: numberId });

    setPending(false);
    if (error) {
      onError(dbErrorMessage("保存できませんでした", error));
      return;
    }
    showToast("日程を保存しました");
    onClose();
    router.refresh();
  }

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
        className="sheet-in safe-bottom relative z-10 max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-2xl bg-[var(--background)] p-4 sm:rounded-2xl"
      >
        <h3 className="text-base font-bold">
          {initial ? "日程を編集" : "日程を追加"}
        </h3>

        <div>
          <span className="text-[15px] font-medium">日付</span>
          <button
            type="button"
            disabled={pending}
            aria-expanded={pickingDate}
            aria-label={date ? `日付 ${formatDateLabel(date)}` : "日付を選ぶ"}
            onClick={() => setPickingDate((open) => !open)}
            className={`${inputClass} flex items-center justify-between text-left tabular-nums`}
          >
            <span className={date ? "" : "text-[var(--muted)]"}>
              {date ? `${date.slice(0, 4)}年 ${formatDateLabel(date)}` : "日付を選ぶ"}
            </span>
            <svg
              viewBox="0 0 14 8"
              width="13"
              height="8"
              aria-hidden
              className={`text-[var(--tint)] transition-transform duration-300 ${pickingDate ? "rotate-180" : ""}`}
            >
              <path d="M1 1l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
          {pickingDate ? (
            <div className="mt-2">
              <LabelCalendar
                basePath={`/numbers/${numberId}`}
                monthAnchor={month}
                selectedDate={date}
                today={today}
                eventsByDate={practiceMap}
                onSelectDate={(next) => {
                  setDate(next);
                  setPickingDate(false);
                }}
                onChangeMonth={(diff) => setMonth((current) => addMonths(current, diff))}
              />
            </div>
          ) : null}
        </div>

        <div className="flex items-end gap-2">
          <label className="block flex-1">
            <span className="text-[15px] font-medium">開始</span>
            <input
              value={startTime}
              placeholder="1900"
              inputMode="numeric"
              disabled={pending}
              onChange={(e) => setStartTime(normalizeTimeInput(e.target.value))}
              onBlur={(e) => setStartTime(finalizeTimeInput(e.target.value))}
              className={inputClass}
            />
          </label>
          <span className="pb-2 text-[15px]">〜</span>
          <label className="block flex-1">
            <span className="text-[15px] font-medium">終了</span>
            <input
              value={endTime}
              placeholder="2100"
              inputMode="numeric"
              disabled={pending}
              onChange={(e) => setEndTime(normalizeTimeInput(e.target.value))}
              onBlur={(e) => setEndTime(finalizeTimeInput(e.target.value))}
              className={inputClass}
            />
          </label>
        </div>
        {/*
          日をまたぐ予定はその場で知らせる (v1.21)。23:00〜06:00 と打ったとき、
          翌朝まで続く扱いになったことが分からないと、打ち間違いなのか
          意図どおりなのか本人にも判断できない
        */}
        {spansMidnight(startTime, endTime) &&
        /^\d{2}:\d{2}$/.test(startTime) &&
        /^\d{2}:\d{2}$/.test(endTime) ? (
          <p className="rounded-lg bg-[var(--surface)] px-3 py-2 text-[13px]">
            日をまたぐ予定として登録します ({formatSpanRange(startTime, endTime)})。
            カレンダーには両日に出ます
          </p>
        ) : null}

        <label className="block">
          <span className="text-[15px] font-medium">場所</span>
          <input
            value={place}
            placeholder="例: スタジオ○○ / 剣道場"
            disabled={pending}
            onChange={(e) => setPlace(e.target.value)}
            className={inputClass}
          />
        </label>

        <label className="block">
          <span className="text-[15px] font-medium">
            メモ <span className="font-normal text-[var(--muted)]">(任意)</span>
          </span>
          <input
            value={note}
            disabled={pending}
            onChange={(e) => setNote(e.target.value)}
            className={inputClass}
          />
        </label>

        <button
          type="button"
          disabled={pending || !valid}
          onClick={save}
          className={buttonClass}
        >
          保存する
        </button>
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          閉じる
        </button>
        {initial && onDelete ? (
          <button type="button" disabled={pending} onClick={onDelete} className={destructiveButtonClass}>
            この練習を削除
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** 「メンバーを追加」「招待リンク」。並べて入らない幅では縦に積む */
const memberActionClass =
  "flex h-[50px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-[17px] font-semibold text-[var(--tint)] active:opacity-70";

/**
 * メンバー管理 (SPEC §6.3)
 *
 * 名簿は profiles 全件から探す (`sel_profiles` が全員に select を許可)。
 * **既定フィルタは「現役のみ」**で、OB にはバッジを出す。
 * 縦イベで OB を誘う場合だけ切り替える運用。
 */
function MembersTab({
  number,
  members,
  isOwner,
  currentUserId,
  invite,
  onInviteChange,
  demo,
  onError,
}: {
  number: NumberInfo;
  members: Member[];
  isOwner: boolean;
  currentUserId: string;
  invite: NumberInvite | null | undefined;
  onInviteChange: (invite: NumberInvite | null) => void;
  demo: boolean;
  onError: (message: string | null) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [candidates, setCandidates] = useState<Member[] | null>(null);
  const [query, setQuery] = useState("");
  const [genreId, setGenreId] = useState<number | null>(null);
  const [generation, setGeneration] = useState<number | null>(null);
  const [includeOb, setIncludeOb] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  /** 「メンバーを追加」の窓 (Figma C4) */
  const [adding, setAdding] = useState(false);
  const [inviting, setInviting] = useState(false);

  // 名簿は owner が「追加」を開いたときだけ取りに行く。
  // 閲覧しかしないメンバーには不要なクエリなので既定では引かない
  useEffect(() => {
    if (!isOwner || !adding || candidates !== null) return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("profiles")
        .select("user_id, username, generation, main_genre_id, role")
        .order("generation", { ascending: false });
      if (cancelled) return;
      if (error) {
        onError(dbErrorMessage("名簿を取得できませんでした", error));
        setCandidates([]);
        return;
      }
      setCandidates(
        (
          (data ?? []) as {
            user_id: string;
            username: string;
            generation: number;
            main_genre_id: number;
            role: string;
          }[]
        )
          // 閲覧のみ (v1.30) はナンバーに入れる対象にしない。
          // OB は縦イベなどで加わることがあるので残す (§3.6)
          .filter((row) => row.role !== "viewer")
          .map((row) => ({
          userId: row.user_id,
          username: row.username,
          generation: row.generation,
          mainGenreId: row.main_genre_id,
          isOb: row.role === "ob",
        })),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [isOwner, adding, candidates, onError]);

  const memberIds = new Set(members.map((m) => m.userId));
  const generations = [
    ...new Set((candidates ?? []).map((c) => c.generation)),
  ].sort((a, b) => b - a);

  const filtered = (candidates ?? [])
    .filter((c) => !memberIds.has(c.userId))
    .filter((c) => includeOb || !c.isOb)
    .filter((c) => genreId === null || c.mainGenreId === genreId)
    .filter((c) => generation === null || c.generation === generation)
    .filter((c) => query.trim() === "" || c.username.includes(query.trim()));

  // 選んだ人をまとめて追加する (v1.65)
  async function addPicked() {
    const ids = [...picked].filter((id) => !memberIds.has(id));
    if (ids.length === 0) return;
    setPending(true);
    onError(null);
    const supabase = createClient();
    const { error } = await supabase
      .from("number_members")
      .insert(ids.map((userId) => ({ number_id: number.id, user_id: userId })));
    setPending(false);
    if (error) {
      onError(dbErrorMessage("追加できませんでした", error));
      return;
    }
    setPicked(new Set());
    setAdding(false);
    showToast(`${ids.length}人をメンバーに追加しました`);
    router.refresh();
  }

  function togglePick(userId: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  async function remove(member: Member) {
    const self = member.userId === currentUserId;
    if (
      !await confirmAction(
        self
          ? `「${number.name}」から脱退しますか?\n自分の予定からも消えます`
          : `${member.username} をメンバーから外しますか?`,
      )
    ) {
      return;
    }
    setPending(true);
    onError(null);
    const supabase = createClient();
    const { error } = await supabase
      .from("number_members")
      .delete()
      .eq("number_id", number.id)
      .eq("user_id", member.userId);
    setPending(false);
    if (error) {
      onError(dbErrorMessage("外せませんでした", error));
      return;
    }
    if (self) {
      // 自分が抜けたらもうこのページは見られない (RLS で 404 になる)
      router.push("/number-cal");
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-5">
      {isOwner ? (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => setAdding(true)}
            className={memberActionClass}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 20a7 7 0 0 1 12.5-4.3M19 14v6M16 17h6" />
            </svg>
            メンバーを追加
          </button>
          {invite !== undefined ? (
            <button type="button" onClick={() => setInviting(true)} className={memberActionClass}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
              </svg>
              招待リンク
            </button>
          ) : null}
        </div>
      ) : null}

      <section>
        <GroupHeader>
          <span className="tabular-nums">{members.length}人</span>
        </GroupHeader>
        <ul className="overflow-hidden rounded-[20px] bg-[var(--cell)]">
          {members.map((member, index) => {
            const name = splitMemberName(member.username);
            const owner = member.userId === number.ownerId;
            const mine = member.userId === currentUserId;
            return (
              <li key={member.userId} className="flex items-center gap-3 pl-4">
                <span
                  aria-hidden
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--tint-soft)] text-[15px] font-bold text-[var(--tint)]"
                >
                  {name.name.slice(0, 1)}
                </span>
                <span
                  className={`flex min-w-0 flex-1 items-center gap-2 py-2.5 pr-4 ${
                    index > 0 ? "border-t border-[var(--separator)]" : ""
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[17px]">
                      {name.name}
                      {mine ? <span className="sr-only">(自分)</span> : null}
                    </span>
                    {name.generation !== null ? (
                      <span className="block truncate text-[14px] text-[var(--muted)]">
                        {name.generation}
                        {name.genre}
                      </span>
                    ) : null}
                  </span>
                  {owner ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--status-partial-bg)] px-2 py-0.5 text-[12px] font-semibold text-[var(--status-partial-fg)]">
                      <CrownGlyph />
                      主催
                    </span>
                  ) : null}
                  {member.isOb ? (
                    <span className="shrink-0 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[12px] font-semibold text-[var(--muted)]">
                      OB
                    </span>
                  ) : null}
                  {/* 主催は外せない。外すと誰も日程を編集できなくなるため */}
                  {(isOwner || mine) && !owner ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => remove(member)}
                      className="shrink-0 px-1 text-[14px] text-[var(--danger-fg)] disabled:opacity-40"
                    >
                      {mine ? "脱退" : "外す"}
                    </button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {isOwner && inviting && invite !== undefined ? (
        <InviteSheet
          numberId={number.id}
          numberName={number.name}
          invite={invite}
          onChange={onInviteChange}
          onClose={() => setInviting(false)}
          demo={demo}
        />
      ) : null}

      {isOwner && adding ? (
        <Sheet
          title="メンバーを追加"
          onClose={() => {
            setAdding(false);
            setPicked(new Set());
          }}
          footer={
            <button
              type="button"
              disabled={pending || picked.size === 0}
              onClick={() => void addPicked()}
              className={buttonClass}
            >
              {picked.size > 0 ? `${picked.size}人を追加` : "追加する人を選ぶ"}
            </button>
          }
        >
        <section className="space-y-2">

          <input
            type="search"
            aria-label="ユーザーIDで検索"
            value={query}
            placeholder="IDで探す"
            onChange={(e) => setQuery(e.target.value)}
            className={inputClass}
          />

          {/* 期とジャンルはプルダウンで絞る (v1.65) */}
          <div className="flex flex-wrap items-center gap-2">
            <FilterMenu
              title="期"
              label="期で絞る"
              align="left"
              summary={generation === null ? "すべて" : `${generation}期`}
              sections={[
                {
                  label: "期",
                  options: [
                    { key: "all", label: "すべて", on: generation === null, onSelect: () => setGeneration(null) },
                    ...generations.map((g) => ({
                      key: String(g),
                      label: `${g}期`,
                      on: generation === g,
                      onSelect: () => setGeneration(g),
                    })),
                  ],
                },
                {
                  label: "OB/OG",
                  options: [
                    { key: "active", label: "現役だけ", on: !includeOb, onSelect: () => setIncludeOb(false) },
                    { key: "ob", label: "OB/OGも含める", on: includeOb, onSelect: () => setIncludeOb(true) },
                  ],
                },
              ]}
            />
            <FilterMenu
              title="ジャンル"
              label="ジャンルで絞る"
              align="left"
              summary={genreId === null ? "すべて" : (GENRE_BY_ID.get(genreId)?.code ?? "")}
              sections={[
                {
                  label: "1ジャン",
                  options: [
                    { key: "all", label: "すべて", on: genreId === null, onSelect: () => setGenreId(null) },
                    ...GENRES.map((genre) => ({
                      key: genre.code,
                      label: genre.code,
                      on: genreId === genre.id,
                      onSelect: () => setGenreId(genre.id),
                    })),
                  ],
                },
              ]}
            />
          </div>

          {candidates === null ? (
            <p className="text-[15px] text-[var(--muted)]">名簿を読み込み中…</p>
          ) : filtered.length === 0 ? (
            <p className="rounded-2xl bg-[var(--cell)] px-4 py-4 text-center text-[15px] text-[var(--muted)]">
              該当する人がいません
            </p>
          ) : (
            <ul className="max-h-80 overflow-y-auto rounded-2xl bg-[var(--cell)]">
              {filtered.map((candidate, index) => {
                const on = picked.has(candidate.userId);
                return (
                  <li key={candidate.userId}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => togglePick(candidate.userId)}
                      className="flex min-h-12 w-full items-center gap-3 px-4 text-left active:bg-[var(--fill)]"
                    >
                      <span className={`flex min-w-0 flex-1 items-center gap-3 self-stretch py-2 ${index > 0 ? "border-t border-[var(--separator)]" : ""}`}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[16px]">{candidate.username}</span>
                          <span className="block truncate text-[13px] text-[var(--muted)]">
                            {candidate.generation}期 {GENRE_BY_ID.get(candidate.mainGenreId)?.code ?? ""}
                            {candidate.isOb ? "・OB/OG" : ""}
                          </span>
                        </span>
                        <span
                          aria-hidden
                          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full transition-colors ${
                            on ? "bg-[var(--tint)] text-white" : "border-2 border-[var(--separator)]"
                          }`}
                        >
                          {on ? (
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M5 12.5l4.5 4.5L19 7.5" />
                            </svg>
                          ) : null}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

        </section>
        </Sheet>
      ) : null}
    </div>
  );
}

/**
 * 本番の日 (SPEC.md §6.3 / v1.65)。主催は日付を選んで変えられる。
 * 未定のときは主催にだけ「まだ決まっていません」と日付の入力を出す
 */
function PerformanceDate({
  numberId,
  date,
  today,
  editable,
  onError,
}: {
  numberId: string;
  date: string | null;
  today: string;
  editable: boolean;
  onError: (message: string | null) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function save(value: string | null) {
    setPending(true);
    onError(null);
    const supabase = createClient();
    const { error } = await supabase
      .from("numbers")
      .update({ performance_date: value })
      .eq("id", numberId);
    setPending(false);
    if (error) {
      onError(dbErrorMessage("本番の日を保存できませんでした", error));
      return;
    }
    showToast(value ? "本番の日を保存しました" : "本番の日を消しました");
    router.refresh();
  }

  return (
    <div className="relative flex min-h-[60px] items-center gap-3 rounded-2xl bg-[var(--cell)] px-4 py-2">
      <span className="w-8 shrink-0 text-center leading-tight tabular-nums">
        {date ? (
          <>
            <span className="block text-[11px] text-[var(--muted)]">{weekdayOf(date)}</span>
            <span className="block text-[17px] font-bold">
              {Number(date.slice(5, 7))}/{Number(date.slice(8, 10))}
            </span>
          </>
        ) : (
          <span className="block text-[13px] font-semibold text-[var(--muted)]">未定</span>
        )}
      </span>
      <span className="min-w-0 flex-1 pl-1">
        <span className="block text-[16px] font-semibold">本番</span>
        <span className={`block text-[13px] ${date ? "text-[var(--muted)]" : editable ? "text-[var(--tint)]" : "text-[var(--muted)]"}`}>
          {date ? performanceCountdown(date, today) : editable ? "本番の日を決める" : "まだ決まっていません"}
        </span>
      </span>
      {editable ? (
        <>
          {/* 行のどこを押しても日付を選べる (見えない日付の欄を行に重ねる) */}
          <label className="absolute inset-0 cursor-pointer rounded-2xl">
            <span className="sr-only">本番の日</span>
            <input
              type="date"
              value={date ?? ""}
              disabled={pending}
              onChange={(event) => void save(event.target.value || null)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
          {date ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => void save(null)}
              aria-label="本番の日を消す"
              className="relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--fill)] text-[var(--muted)] disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          ) : (
            <span aria-hidden className="text-[18px] text-[var(--muted)]">›</span>
          )}
        </>
      ) : null}
    </div>
  );
}

/** 日付の曜日 (一文字) */
function weekdayOf(date: string): string {
  return ["日", "月", "火", "水", "木", "金", "土"][new Date(`${date}T00:00:00Z`).getUTCDay()];
}

/** 主催の印 (Figma C2 の王冠) */
function CrownGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 10H5L3 8z" />
    </svg>
  );
}

/** 人数の印 */
function PeopleGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
      <circle cx="17" cy="9" r="2.6" />
      <path d="M17.5 14.6c2.3.3 3.7 2 4 4.4" />
    </svg>
  );
}
