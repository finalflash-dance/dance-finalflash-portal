"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AttendanceSheet } from "@/components/AttendanceSheet";
import { FilterMenu } from "@/components/FilterMenu";
import {
  ErrorMessage,
  buttonClass,
  destructiveButtonClass,
  inputClass,
  secondaryButtonClass,
  smallButtonClass,
  smallDestructiveButtonClass,
} from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import { GENRES, GENRE_BY_ID } from "@/lib/constants";
import { formatSpanRange, spansMidnight } from "@/lib/day-span";
import { dbErrorMessage } from "@/lib/error-message";
import { numberColor, performanceCountdown } from "@/lib/numbers";
import { useCanWrite } from "@/lib/role";
import { createClient } from "@/lib/supabase/client";
import { showToast } from "@/lib/toast";
import {
  finalizeTimeInput,
  formatDateLabel,
  normalizeDateInput,
  normalizeTimeInput,
  todayInTokyo,
} from "@/lib/time";

import { AttendanceTable } from "./AttendanceTable";

/**
 * ナンバー詳細 (SPEC.md §6.3 / §6.7.12 / v1.56)
 *
 * - ① メンバー → ② 練習予定 → ③ 出欠表 の3段階で状況を見渡せる
 * - 日程: メンバーは閲覧のみ。owner は追加/編集/削除
 * - メンバー: owner は名簿から追加/削除。メンバーは自分の脱退のみ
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
}: {
  number: NumberInfo;
  members: Member[];
  events: NumberEvent[];
  currentUserId: string;
  isAdmin?: boolean;
}) {
  const canWrite = useCanWrite();
  const isMember = members.some((m) => m.userId === currentUserId);
  // 主催でも、閲覧のみ (v1.30) になったら編集の操作は出さない。
  const isOwner = number.ownerId === currentUserId && canWrite;
  const adminReadOnly = isAdmin && !isMember && !isOwner;

  const [tab, setTab] = useState<"members" | "events" | "table">(
    isOwner && members.length <= 1 && events.length === 0 ? "members" : "events",
  );
  const [error, setError] = useState<string | null>(null);
  const color = numberColor(number.id);
  const today = todayInTokyo();
  const upcomingCount = events.filter((e) => e.date >= today).length;

  const steps: {
    id: "members" | "events" | "table";
    label: string;
    status: string;
    done: boolean;
  }[] = [
    {
      id: "members",
      label: "メンバー",
      status: `${members.length}人`,
      done: members.length > 1,
    },
    {
      id: "events",
      label: "練習予定",
      status: `今後${upcomingCount}件`,
      done: upcomingCount > 0,
    },
    {
      id: "table",
      label: "出欠表",
      status: events.length > 0 ? "集計あり" : "—",
      done: events.length > 0 && members.length > 1,
    },
  ];

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-3">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="h-3.5 w-3.5 shrink-0 rounded-full"
          style={{ backgroundColor: color.bg }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-[28px] font-bold leading-tight">{number.name}</h1>
            {adminReadOnly ? (
              <span className="rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--muted)]">
                3役閲覧モード(参加外)
              </span>
            ) : null}
          </div>
          <p className="text-[14px] text-[var(--muted)]">
            メンバー{members.length}人{isOwner ? "・あなたが主催" : ""}
          </p>
        </div>
      </div>

      {number.performanceDate !== undefined ? (
        <PerformanceDate
          numberId={number.id}
          date={number.performanceDate}
          today={today}
          editable={isOwner}
          onError={setError}
        />
      ) : null}

      <nav aria-label="ナンバーの手順">
        <ol className="grid grid-cols-3 gap-1.5">
          {steps.map((s, index) => {
            const on = tab === s.id;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={on ? "step" : undefined}
                  onClick={() => {
                    setError(null);
                    setTab(s.id);
                  }}
                  className={`w-full rounded-2xl px-2.5 py-2 text-left transition-[background-color,box-shadow] ${
                    on
                      ? "bg-[var(--background)] shadow-[0_0_0_2px_var(--tint)]"
                      : "bg-[var(--cell)] active:opacity-70"
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-[14px] font-semibold leading-tight">
                    <span
                      aria-hidden
                      className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                        s.done
                          ? "bg-[var(--status-present-solid)] text-white"
                          : on
                            ? "bg-[var(--tint-solid)] text-white"
                            : "bg-[var(--fill)] text-[var(--muted)]"
                      }`}
                    >
                      {s.done ? "✓" : index + 1}
                    </span>
                    <span className="truncate">{s.label}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[12px] text-[var(--muted)] tabular-nums">
                    {s.status}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <ErrorMessage>{error}</ErrorMessage>

      {tab === "events" ? (
        <EventsTab
          numberId={number.id}
          numberName={number.name}
          events={events}
          isOwner={isOwner}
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
  numberName,
  events,
  isOwner,
  readOnly,
  currentUserId,
  onError,
}: {
  numberId: string;
  /** 出欠管理窓の見出しに使う (v1.21) */
  numberName: string;
  events: NumberEvent[];
  isOwner: boolean;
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
  const today = todayInTokyo();

  async function remove(event: NumberEvent) {
    if (
      !await confirmAction(
        `${formatDateLabel(event.date)} ${formatSpanRange(event.startTime, event.endTime)} の予定を削除しますか?`,
      )
    ) {
      return;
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
      return;
    }
    router.refresh();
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

  return (
    <div className="space-y-3">
      {isOwner ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            onError(null);
            setCreating(true);
          }}
          className={secondaryButtonClass}
        >
          日程を追加する
        </button>
      ) : readOnly ? null : (
        <p className="text-[13px] text-[var(--muted)]">
          日程を変えられるのは主催だけです。
        </p>
      )}

      {events.length === 0 ? (
        <p className="rounded-xl bg-[var(--cell)] px-4 py-6 text-center text-[15px] text-[var(--muted)]">
          登録されている日程はありません
        </p>
      ) : (
        <ul className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--cell)]">
          {events.map((event) => {
            const isClaim = event.source === "claim";
            return (
              <li
                key={event.id}
                className={`flex items-center gap-2 px-3 py-2 ${
                  event.date < today ? "opacity-50" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onError(null);
                    setAttending(event);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="flex flex-wrap items-center gap-x-1.5 text-[16px] leading-[22px]">
                    <span className="font-semibold">
                      {formatDateLabel(event.date)}
                    </span>
                    <span className="tabular-nums">
                      {formatSpanRange(event.startTime, event.endTime)}
                    </span>
                    {isClaim ? (
                      <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-semibold text-[var(--tint)]">
                        空き申請
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-[14px] leading-[20px] text-[var(--muted)]">
                    {[
                      event.place,
                      event.note,
                      isClaim && event.claimOwnerName ? `申請: ${event.claimOwnerName}` : null,
                    ]
                      .filter(Boolean)
                      .join("・")}
                  </p>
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
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        onError(null);
                        setEditing(event);
                      }}
                      className={smallButtonClass}
                    >
                      編集
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => remove(event)}
                      className={smallDestructiveButtonClass}
                    >
                      削除
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {creating || editing ? (
        <EventEditor
          numberId={numberId}
          initial={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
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
  onClose,
  onError,
}: {
  numberId: string;
  initial: NumberEvent | null;
  onClose: () => void;
  onError: (message: string | null) => void;
}) {
  const router = useRouter();
  // **新規は空で開く。** 今日の日付が入っていると、iOS の数字キーボードでは
  // ハイフンを打てないので「20260910」と入れるために10回以上消す必要があった。
  // 編集のときは今の値を見せる (何を直しているのか分からなくなるため)
  const [date, setDate] = useState(initial?.date ?? "");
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

        <label className="block">
          <span className="text-[15px] font-medium">日付</span>
          <input
            value={date}
            placeholder="20260910"
            inputMode="numeric"
            disabled={pending}
            autoFocus={!initial}
            onChange={(e) => setDate(normalizeDateInput(e.target.value))}
            onBlur={(e) => setDate(normalizeDateInput(e.target.value))}
            className={inputClass}
          />
          <span className="mt-1 block text-[13px] text-[var(--muted)]">
            数字だけで入力できます (20260910 → 2026-09-10)
          </span>
        </label>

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
      </div>
    </div>
  );
}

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
  onError,
}: {
  number: NumberInfo;
  members: Member[];
  isOwner: boolean;
  currentUserId: string;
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

  // 名簿は owner が「追加」を開いたときだけ取りに行く。
  // 閲覧しかしないメンバーには不要なクエリなので既定では引かない
  useEffect(() => {
    if (!isOwner || candidates !== null) return;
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
  }, [isOwner, candidates, onError]);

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
    <div className="space-y-4">
      <section className="space-y-2">
        <h2 className="text-[15px] font-bold">メンバー({members.length}人)</h2>
        <ul className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--cell)]">
          {members.map((member) => (
            <li key={member.userId} className="flex items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-[15px]">
                {member.username}
                {member.userId === number.ownerId ? (
                  <span className="ml-1 text-[13px] text-[var(--muted)]">(主催)</span>
                ) : null}
                {member.isOb ? (
                  <span className="ml-1 rounded bg-[var(--surface)] px-1 text-[10px] text-[var(--muted)]">
                    OB/OG
                  </span>
                ) : null}
              </span>
              {/* 主催は外せない。外すと誰も日程を編集できなくなるため */}
              {(isOwner || member.userId === currentUserId) &&
              member.userId !== number.ownerId ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => remove(member)}
                  className={smallButtonClass}
                >
                  {member.userId === currentUserId ? "脱退" : "外す"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {isOwner ? (
        <section className="space-y-2">
          <h2 className="text-[15px] font-bold">メンバーを追加</h2>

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

          {picked.size > 0 ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => void addPicked()}
              className={`${buttonClass} rise-in w-full`}
            >
              {picked.size}人を追加
            </button>
          ) : null}
        </section>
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

  if (!date && !editable) return null;

  return (
    <section className="flex min-h-14 items-center gap-3 rounded-2xl bg-[var(--cell)] px-4 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-[var(--muted)]">本番</span>
        {date ? (
          <span className="block text-[17px] font-semibold tabular-nums">
            {formatDateLabel(date)}
            <span className="ml-2 text-[var(--tint)]">{performanceCountdown(date, today)}</span>
          </span>
        ) : (
          <span className="block text-[15px] text-[var(--muted)]">まだ決まっていません</span>
        )}
      </span>
      {editable ? (
        <span className="flex shrink-0 items-center gap-2">
          <label className="relative">
            <span className="sr-only">本番の日</span>
            <input
              type="date"
              value={date ?? ""}
              disabled={pending}
              onChange={(event) => void save(event.target.value || null)}
              className="h-10 rounded-full bg-[var(--fill)] px-3 text-[15px] font-semibold text-[var(--tint)] disabled:opacity-50"
            />
          </label>
          {date ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => void save(null)}
              aria-label="本番の日を消す"
              className="grid h-10 w-10 place-items-center rounded-full bg-[var(--fill)] text-[var(--muted)] disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          ) : null}
        </span>
      ) : null}
    </section>
  );
}
