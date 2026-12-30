"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import {
  ATTENDANCE_REASON_MAX,
  ATTENDANCE_REASON_PRESETS,
  attendanceBucket,
  attendsByDefault,
  buildParticipants,
  countAttendance,
  defaultAttendanceTime,
  isValidAttendanceTime,
  type AttendanceBucket,
  type AttendanceRow,
  type Participant,
} from "@/lib/attendance";
import { AttendanceTimePicker } from "@/components/AttendanceTimePicker";
import { ReservationSheetButton } from "@/components/ReservationSheetButton";
import { SlotNoteSection } from "@/components/SlotNoteSection";
import { GroupHeader } from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import { formatSpanRange } from "@/lib/day-span";
import { loadGenreAudience } from "@/lib/genre-audience";
import { loadShowcaseChoreographers, withChoreographers } from "@/lib/showcases";
import { memberCodeLabel, splitMemberName } from "@/lib/member-name";
import { dbErrorMessage } from "@/lib/error-message";
import { useCanClaimForEvent, useCanWrite, useRole } from "@/lib/role";
import { useSchemaV2 } from "@/lib/schema-context";
import { isMissingRelation } from "@/lib/schema-errors";
import { createClient } from "@/lib/supabase/client";
import {
  formatDateLabel,
  formatTimeRange,
  todayInTokyo,
} from "@/lib/time";
import { showToast } from "@/lib/toast";
import type { AttendanceStatus, DateString } from "@/lib/types";

/**
 * 出欠管理窓 (SPEC.md §6.4.2 / v1.58)
 *
 * タブ②・タブ③(一覧/時間/部屋)の**どこからでも**開く同じ窓。
 * 対象は公式練・スタ練・ナンバー練・空き申請(ジャンル練/ナンバー練)。
 * 旧データやマスクされた申請は詳細表示(自分の申請のみ取消可)。
 *
 * 上部: 参加者と出欠状況の一覧
 * 下部: 自分の出欠登録 (出席 / 欠席 / 遅刻+時刻 / 早退+時刻)
 *
 * **お知らせは出さない (v1.11 で廃止)。**
 */

export type AttendanceTarget =
  | {
      kind: "slot";
      /** 書き込み先。まとめた場合は代表のコマ */
      id: string;
      /**
       * まとめた元のコマ全部 (SPEC §6.4-1 / v1.12)。同じ練習で部屋を2つ
       * 押さえていると、**出欠は部屋ごとのコマに付く**。読むときは全部を見て、
       * 書くときは代表に寄せる (寄せないと1人が2行持つことになる)。
       */
      ids: string[];
    }
  | { kind: "numberEvent"; id: string }
  /** スタ練 (§6.3.1 / v1.24)。対象はそのジャンルを持つ現役全員 */
  | { kind: "studioPractice"; id: string; genreId: number }
  /** 空き申請のジャンル練 / ナンバー練 (SPEC §6.1 / §6.4.2 / v1.58) */
  | {
      kind: "claim";
      id: string;
      usageType: "genre" | "number";
      genreId?: number | null;
      numberId?: string | null;
      ownerId?: string | null;
    }
  /** 旧データの空き申請など、出欠の対象にならないもの (SPEC §6.4.2) */
  | {
      kind: "info";
      claimId?: string;
      ownerId?: string | null;
      /** バトル・セッション会の申請。申請できる人なら誰でも取り消せる (§3.9) */
      eventClaim?: boolean;
    };

export function AttendanceSheet({
  target,
  title,
  date,
  startTime,
  endTime,
  location,
  note,
  color,
  currentUserId,
  onClose,
}: {
  target: AttendanceTarget;
  title: string;
  date: DateString;
  startTime: string;
  endTime: string;
  location: string;
  /** メモ (持ち物・集合場所など。v1.32.5) */
  note?: string | null;
  /** 予定の色 (遅刻・早退のダイヤルの横のコマに使う。v1.74) */
  color?: string;
  currentUserId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [participants, setParticipants] = useState<Participant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [draftStatus, setDraftStatus] = useState<AttendanceStatus | null>(null);
  const [draftTime, setDraftTime] = useState("");
  /** 理由 (v1.33)。空のままでも登録できる */
  const [draftReason, setDraftReason] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // 「出席」と理由は DB の 0024・0026 から (v1.49。済んでいない DB では出さない・送らない)
  const schemaV2 = useSchemaV2();
  // 1月からの練習は、答えていない人も参加 (v1.93)。「出席」を答えられない DB でも同じ
  const byDefault = attendsByDefault(date) || !schemaV2;

  const load = useCallback(async () => {
    if (target.kind === "info") {
      setParticipants([]);
      return;
    }
    const supabase = createClient();

    const people: People =
      target.kind === "slot"
        ? await loadSlotParticipants(supabase, target.id, date)
        : target.kind === "studioPractice"
          ? await loadStudioParticipants(supabase, target.id, target.genreId, date)
          : target.kind === "claim"
            ? target.usageType === "genre"
              ? target.genreId != null
                ? await loadGenreClaimParticipants(supabase, target.id, target.genreId, date)
                : { people: [] }
              : target.numberId
                ? await loadNumberMembersById(supabase, target.numberId)
                : { people: [] }
            : await loadNumberParticipants(supabase, target.id);

    if (people.error) {
      setError(people.error);
      setParticipants([]);
      return;
    }

    const query = supabase
      .from("attendances")
      .select(schemaV2 ? "user_id, status, time_value, reason" : "user_id, status, time_value");
    const { data, error: attendanceError } =
      target.kind === "slot"
        ? await query.in("slot_id", target.ids)
        : target.kind === "studioPractice"
          ? await query.eq("genre_practice_id", target.id)
          : target.kind === "claim"
            ? await query.eq("claim_id", target.id)
            : await query.eq("number_event_id", target.id);

    if (attendanceError) {
      if (target.kind === "claim" && isMissingRelation(attendanceError)) {
        setParticipants(buildParticipants(people.people, [], byDefault));
        return;
      }
      setError(dbErrorMessage("出欠を取得できませんでした", attendanceError));
      setParticipants([]);
      return;
    }

    const rows: AttendanceRow[] = (
      (data ?? []) as unknown as {
        user_id: string;
        status: AttendanceStatus;
        time_value: string | null;
        reason?: string | null;
      }[]
    ).map((row) => ({
      userId: row.user_id,
      status: row.status,
      timeValue: row.time_value ? row.time_value.slice(0, 5) : null,
      reason: row.reason ?? null,
    }));

    // まとめたコマを読むと、まとめる前に別々の部屋へ登録した人が二重に出る。
    // buildParticipants は1人1行を前提にしているのでここで潰す
    const unique = new Map<string, AttendanceRow>();
    for (const row of rows) {
      if (!unique.has(row.userId)) unique.set(row.userId, row);
    }

    setParticipants(buildParticipants(people.people, [...unique.values()], byDefault));
  }, [target, date, schemaV2, byDefault]);

  useEffect(() => {
    load();
  }, [load]);

  const canWrite = useCanWrite();
  const me = participants?.find((p) => p.userId === currentUserId) ?? null;
  // 閲覧のみ (v1.30) は公式練・スタ練の参加者からは外れているが、
  // ナンバーには所属が残ることがある。見えていても答えさせない
  const isParticipant = me !== null && canWrite;

  const canClaimForEvent = useCanClaimForEvent();
  const cancellableClaimId =
    target.kind === "claim" && target.ownerId === currentUserId
      ? target.id
      : target.kind === "info" &&
          target.claimId &&
          (target.ownerId === currentUserId || (target.eventClaim && canClaimForEvent))
        ? target.claimId
        : null;

  /** 状態のボタンを押したら、その場で時刻 (遅刻・早退) と理由の欄を開く */
  function startDraft(status: AttendanceStatus) {
    const current = me?.attendance?.status === status ? me.attendance : null;
    setDraftStatus(status);
    setDraftTime(
      status === "late" || status === "leave_early"
        ? (defaultAttendanceTime(status, startTime, endTime, current?.timeValue ?? null) ?? "")
        : "",
    );
    setDraftReason(current?.reason ?? "");
  }

  /**
   * 欠席も「欠席で登録する」を押して決める (v1.33)。以前は押した瞬間に
   * 確認の窓を出していたが、理由の欄を挟んだので押し間違いはここで止まる
   */
  async function save(status: AttendanceStatus, timeValue: string | null, reason: string) {
    if (target.kind === "info") return;

    setPending(true);
    setError(null);
    const supabase = createClient();
    const key =
      target.kind === "slot"
        ? "slot_id"
        : target.kind === "studioPractice"
          ? "genre_practice_id"
          : target.kind === "claim"
            ? "claim_id"
            : "number_event_id";
    const { error: writeError } = await supabase.from("attendances").upsert(
      {
        user_id: currentUserId,
        [key]: target.id,
        status,
        time_value: timeValue,
        ...(schemaV2 ? { reason: reason.trim() || null } : {}),
      },
      { onConflict: `user_id,${key}` },
    );

    if (writeError) {
      setPending(false);
      if (target.kind === "claim" && isMissingRelation(writeError)) {
        setError("出欠の保存にはデータベース更新(0034)の適用が必要です。");
        return;
      }
      setError(describeError(writeError));
      return;
    }

    // まとめた練習では、代表以外のコマに前の登録が残っていることがある。
    // 消しておかないと「欠席」を取り消しても片方が残り続ける
    if (target.kind === "slot" && target.ids.length > 1) {
      const others = target.ids.filter((id) => id !== target.id);
      await supabase
        .from("attendances")
        .delete()
        .eq("user_id", currentUserId)
        .in("slot_id", others);
    }

    // 読み直してから入力欄を閉じる。先に閉じると、欠席を登録した直後に「参加」が選ばれて見える (v1.93)
    await load();
    setPending(false);
    setDraftStatus(null);
    setDraftTime("");
    setDraftReason("");
    showToast(`${STATUS_WORD[status]}で登録しました`);
  }

  async function reset() {
    if (target.kind === "info") return;
    setPending(true);
    setError(null);
    const supabase = createClient();
    const remove = supabase
      .from("attendances")
      .delete()
      .eq("user_id", currentUserId);
    // まとめた練習は、どの部屋のコマに付いていても消す
    const { error: deleteError } =
      target.kind === "slot"
        ? await remove.in("slot_id", target.ids)
        : target.kind === "studioPractice"
          ? await remove.eq("genre_practice_id", target.id)
          : target.kind === "claim"
            ? await remove.eq("claim_id", target.id)
            : await remove.eq("number_event_id", target.id);

    if (deleteError) {
      setPending(false);
      setError(dbErrorMessage("取り消せませんでした", deleteError));
      return;
    }
    await load();
    setPending(false);
    setDraftStatus(null);
    if (byDefault) showToast("参加に戻しました");
  }

  /** 「参加」を押した。最初から参加の練習では行を作らず、欠席などの行を消して戻す (v1.93) */
  function pickPresent() {
    if (!byDefault) {
      save("present", null, "");
    } else if (me?.status === "present") {
      setDraftStatus(null);
    } else {
      reset();
    }
  }

  async function cancelClaim() {
    if (!cancellableClaimId) return;
    if (
      !await confirmAction(
        `${formatTimeRange(startTime, endTime)} の申請を取り消しますか?`,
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
      .eq("id", cancellableClaimId);
    setPending(false);
    if (deleteError) {
      setError(dbErrorMessage("取消に失敗しました", deleteError));
      return;
    }
    showToast("申請を取り消しました");
    onClose();
    router.refresh();
  }

  // 公式練を空きにする (v1.82 / SPEC §6.4.2)。折衝・3役が、今日から先の公式練で使う。
  // 公開済みかどうかとジャンルはサーバーが確かめる (下書きのコマは窓に出てこない)
  const role = useRole();
  const canVacate =
    target.kind === "slot" &&
    (role === "coordinator" || role === "admin") &&
    date >= todayInTokyo();

  async function vacateSlot() {
    if (target.kind !== "slot") return;
    if (
      !await confirmAction({
        message: `${formatDateLabel(date)} ${formatTimeRange(startTime, endTime)}\n${location}\n\nこの公式練を空きにしますか? 対象の人に中止のお知らせが届きます。出欠の記録は消えます。`,
        confirmLabel: "空きにする",
        destructive: true,
      })
    ) {
      return;
    }
    setPending(true);
    setError(null);
    const response = await fetch("/api/slots/vacate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: target.ids }),
    }).catch(() => null);
    setPending(false);
    const body = (await response?.json().catch(() => null)) as
      | { notified?: number; error?: string }
      | null;
    if (!response || (!response.ok && response.status !== 207)) {
      setError(body?.error ?? "空きにできませんでした。通信を確かめてもう一度お試しください。");
      return;
    }
    showToast(
      response.status === 207
        ? (body?.error ?? "空きにしましたが、お知らせは送れませんでした")
        : `空きにしました。${body?.notified ?? 0}人にお知らせしました`,
    );
    onClose();
    router.refresh();
  }

  // 人数の帯 (v1.45)。状態ごとの人数と、押したら絞り込む
  const [filter, setFilter] = useState<AttendanceBucket | null>(null);
  const buckets = byDefault ? BUCKETS.filter((b) => b.id !== "none") : BUCKETS;
  const counts = countAttendance(participants ?? []);
  const shown = sortForList(participants ?? [], currentUserId).filter(
    (p) => filter === null || attendanceBucket(p.status) === filter,
  );
  const current = draftStatus ?? me?.status ?? null;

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
        aria-labelledby="attendance-title"
        className="sheet-in safe-bottom relative z-10 flex max-h-[90dvh] w-full max-w-md flex-col rounded-t-[22px] bg-[var(--background)] sm:rounded-[22px]"
      >
        <span aria-hidden className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-[var(--border)] sm:hidden" />

        {/* ① 予定 (Figma B2: 左上に閉じる、見出し、時計と場所の行) */}
        <header className="shrink-0 px-5 pb-4 pt-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="glass glass-press grid h-11 w-11 place-items-center rounded-full text-[var(--foreground)]"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
          <h2 id="attendance-title" className="mt-4 text-[22px] font-bold leading-tight">
            {title}
          </h2>
          <p className="mt-2 flex items-center gap-2 text-[15px] text-[var(--muted)] tabular-nums">
            <Icon d="M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" />
            {formatDateLabel(date)} {formatSpanRange(startTime, endTime)}
          </p>
          {location ? (
            <p className="mt-1 flex min-w-0 items-center gap-2 text-[15px] text-[var(--muted)]">
              <Icon d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />
              <span className="truncate">{location}</span>
            </p>
          ) : null}
          {/* 職員に見せる施設の予約表 (v1.70。§6.11)。その月の画像が無ければ出ない */}
          <ReservationSheetButton date={date} location={location} />
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-6">
          {target.kind === "slot" ? (
            <SlotNoteSection slotIds={target.ids.length > 0 ? target.ids : [target.id]} />
          ) : note?.trim() ? (
            <p className="whitespace-pre-wrap break-words rounded-xl bg-[var(--cell)] px-3 py-2 text-[14px]">
              {note.trim()}
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-xl bg-[var(--danger-bg)] px-3 py-2 text-[15px] text-[var(--danger-fg)]">
              {error}
            </p>
          ) : null}

          {target.kind === "info" ? (
            <p className="text-[15px] text-[var(--muted)]">この予定に出欠登録はありません</p>
          ) : participants === null ? (
            <div className="space-y-3" aria-busy="true">
              <div className="h-2 animate-pulse rounded-full bg-[var(--fill)]" />
              <div className="h-24 animate-pulse rounded-2xl bg-[var(--fill)]" />
            </div>
          ) : (
            <>
              {/* ② 人数の帯と凡例 (1行)。凡例を押すと参加者をその状態だけにする */}
              <section aria-label="出欠の人数" className="space-y-2">
                <div className="flex h-2 gap-[3px]">
                  {participants.length === 0 ? (
                    <span className="h-full flex-1 rounded-full bg-[var(--fill)]" />
                  ) : (
                    buckets.map((bucket) =>
                      counts[bucket.id] > 0 ? (
                        <span
                          key={bucket.id}
                          className="h-full rounded-full transition-[flex-grow] duration-300"
                          style={{ flexGrow: counts[bucket.id], backgroundColor: bucket.color }}
                        />
                      ) : null,
                    )
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {buckets.map((bucket) => {
                    const on = filter === bucket.id;
                    return (
                      <button
                        key={bucket.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setFilter(on ? null : bucket.id)}
                        className={`-mx-1 flex items-center gap-1.5 whitespace-nowrap rounded-full px-1 py-1 text-[13px] text-[var(--muted)] transition-colors ${
                          on ? "bg-[var(--fill)]" : ""
                        }`}
                      >
                        <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: bucket.color }} />
                        {bucket.label}
                        <span className="text-[15px] font-semibold text-[var(--foreground)] tabular-nums">
                          {counts[bucket.id]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* ③ 自分の出欠 (丸い切り替え。遅刻・早退・欠席は押すと時刻と理由の欄が開く) */}
              {isParticipant ? (
                <section aria-label="自分の出欠">
                  <GroupHeader>自分の出欠</GroupHeader>
                  <StatusSwitch
                    value={current}
                    statuses={(schemaV2 ? ["present", "late", "leave_early", "absent"] : ["late", "leave_early", "absent"]) as AttendanceStatus[]}
                    disabled={pending}
                    onPick={(status) =>
                      status === "present" ? pickPresent() : startDraft(status)
                    }
                  />

                  {draftStatus ? (
                    <div className="mt-3 space-y-3 rounded-2xl bg-[var(--cell)] p-3">
                      {draftStatus === "late" || draftStatus === "leave_early" ? (
                        // 時刻はダイヤルで1分刻み (SPEC §6.4.2 / v1.74。Haru「早退と遅刻も同じダイヤル式のUIにして1分単位で」)
                        <AttendanceTimePicker
                          status={draftStatus}
                          title={title}
                          color={color}
                          startTime={startTime}
                          endTime={endTime}
                          value={draftTime}
                          disabled={pending}
                          onChange={setDraftTime}
                        />
                      ) : null}

                      {/* 理由 (v1.33)。よくあるものは押すだけで入る。もう一度押すと外れる */}
                      {schemaV2 ? (
                        <>
                          <div className="flex flex-wrap gap-1.5">
                            {ATTENDANCE_REASON_PRESETS.map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                disabled={pending}
                                aria-pressed={draftReason === preset}
                                onClick={() => setDraftReason((prev) => (prev === preset ? "" : preset))}
                                className={`h-9 rounded-full px-3 text-[14px] transition-colors ${
                                  draftReason === preset
                                    ? "bg-[var(--primary)] font-semibold text-[var(--primary-fg)]"
                                    : "bg-[var(--fill)]"
                                }`}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                          <input
                            aria-label="理由"
                            value={draftReason}
                            placeholder="理由(任意)"
                            maxLength={ATTENDANCE_REASON_MAX}
                            disabled={pending}
                            onChange={(e) => setDraftReason(e.target.value)}
                            className="h-11 w-full rounded-xl bg-[var(--fill)] px-3 text-[16px] outline-none focus:ring-2 focus:ring-[var(--tint)]"
                          />
                        </>
                      ) : null}

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setDraftStatus(null)}
                          disabled={pending}
                          className="h-12 flex-1 rounded-full bg-[var(--fill)] text-[16px] font-semibold"
                        >
                          やめる
                        </button>
                        <button
                          type="button"
                          disabled={pending || (draftStatus !== "absent" && !isValidAttendanceTime(draftTime))}
                          onClick={() =>
                            save(draftStatus, draftStatus === "absent" ? null : draftTime.trim(), draftReason)
                          }
                          className="h-12 flex-[2] rounded-full bg-[var(--primary)] text-[16px] font-semibold text-[var(--primary-fg)] disabled:opacity-40"
                        >
                          {STATUS_WORD[draftStatus]}で登録する
                        </button>
                      </div>
                    </div>
                  ) : me?.attendance && !(byDefault && me.status === "present") ? (
                    <div className="mt-1.5 flex items-center justify-between gap-3 px-4">
                      <span className="min-w-0 text-[13px] leading-snug text-[var(--muted)] [overflow-wrap:anywhere]">
                        {me.attendance.timeValue || me.attendance.reason
                          ? [statusText(me.attendance), me.attendance.reason].filter(Boolean).join("・")
                          : ""}
                      </span>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={reset}
                        className="shrink-0 text-[13px] text-[var(--danger-fg)] disabled:opacity-40"
                      >
                        {byDefault ? "参加に戻す" : "回答を取り消す"}
                      </button>
                    </div>
                  ) : null}
                </section>
              ) : canWrite ? (
                <p className="rounded-xl bg-[var(--cell)] px-3 py-2.5 text-[13px] text-[var(--muted)]">
                  この練習の参加対象ではないため、出欠は付けられません。
                </p>
              ) : null}

              {/* ④ 参加者 (頭文字・名前・期とジャンル・右に状態) */}
              <section aria-label="参加者">
                <GroupHeader>
                  参加者{" "}
                  <span className="tabular-nums">
                    {filter ? `${shown.length} / ${participants.length}人` : `${participants.length}人`}
                  </span>
                </GroupHeader>
                {shown.length === 0 ? (
                  <p className="py-4 text-center text-[14px] text-[var(--muted)]">該当する人はいません</p>
                ) : (
                  <ul className="overflow-hidden rounded-[20px] bg-[var(--cell)]">
                    {shown.map((participant, index) => {
                      const bucket = BUCKET_BY_ID[attendanceBucket(participant.status)];
                      const mine = participant.userId === currentUserId;
                      const member = splitMemberName(participant.username);
                      const code = memberCodeLabel(member);
                      return (
                        <li key={participant.userId} className="flex items-center gap-3 pl-4">
                          <span
                            aria-hidden
                            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--tint-soft)] text-[15px] font-bold text-[var(--tint)]"
                          >
                            {member.name.slice(0, 1)}
                          </span>
                          <span
                            className={`flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-4 ${
                              index > 0 ? "border-t border-[var(--separator)]" : ""
                            }`}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[17px]">
                                {member.name}
                                {mine ? <span className="sr-only">(自分)</span> : null}
                              </span>
                              {code ? (
                                <span className="block truncate text-[14px] text-[var(--muted)]">{code}</span>
                              ) : null}
                              {/* 理由は切らずに全部出す。ほかに読める場所が無い (v1.92) */}
                              {participant.attendance?.reason ? (
                                <span className="block text-[14px] leading-snug [overflow-wrap:anywhere]">
                                  {participant.attendance.reason}
                                </span>
                              ) : null}
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5 text-[15px] text-[var(--muted)] tabular-nums">
                              <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: bucket.color }} />
                              {participant.attendance ? statusText(participant.attendance) : bucket.label}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </>
          )}

          {canVacate ? (
            <section className="pt-1">
              <button
                type="button"
                disabled={pending}
                onClick={vacateSlot}
                className="w-full rounded-xl border border-[var(--danger-fg)] py-3 text-[15px] font-semibold text-[var(--danger-fg)] disabled:opacity-40"
              >
                {pending ? "空きにしています…" : "公式練をやめて空きにする"}
              </button>
            </section>
          ) : null}

          {cancellableClaimId && canWrite ? (
            <section className="pt-1">
              <button
                type="button"
                disabled={pending}
                onClick={cancelClaim}
                className="w-full rounded-xl border border-[var(--danger-fg)] py-3 text-[15px] font-semibold text-[var(--danger-fg)] disabled:opacity-40"
              >
                {pending ? "取消中…" : "申請を取り消す"}
              </button>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** 小さな線のアイコン */
function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      <path d={d} />
    </svg>
  );
}

// ---------- 状態の見た目 (v1.45) ----------

/**
 * 人数の帯と参加者の色。遅刻と早退は「一部だけ出る」としてまとめる。
 * 色は globals.css のトークン (v1.50.2。両テーマで AA)。
 * color は帯・丸 (文字を載せない)、fg は soft や面の上の文字
 */
const BUCKETS: { id: AttendanceBucket; label: string; color: string; fg: string; soft: string }[] = [
  { id: "present", label: "参加", color: "var(--status-present-dot)", fg: "var(--status-present-fg)", soft: "var(--status-present-bg)" },
  { id: "partial", label: "遅刻・早退", color: "var(--status-partial-dot)", fg: "var(--status-partial-fg)", soft: "var(--status-partial-bg)" },
  { id: "absent", label: "欠席", color: "var(--status-absent-dot)", fg: "var(--status-absent-fg)", soft: "var(--status-absent-bg)" },
  { id: "none", label: "未回答", color: "var(--status-none-dot)", fg: "var(--muted)", soft: "var(--fill)" },
];
const BUCKET_BY_ID = Object.fromEntries(BUCKETS.map((b) => [b.id, b])) as Record<AttendanceBucket, (typeof BUCKETS)[number]>;

/** 切り替えと行に出す言葉 (Figma B2: 出席は「参加」) */
const STATUS_WORD: Record<AttendanceStatus, string> = {
  present: "参加",
  late: "遅刻",
  leave_early: "早退",
  absent: "欠席",
};

/** 行の右の言葉。遅刻は「19:30から」、早退は「20:00まで」 */
function statusText(row: AttendanceRow): string {
  if (row.status === "late" && row.timeValue) return `${row.timeValue}から`;
  if (row.status === "leave_early" && row.timeValue) return `${row.timeValue}まで`;
  return STATUS_WORD[row.status];
}

/**
 * 自分の出欠の丸い切り替え (Figma B2)。白い印が選んだところへ滑る。
 * 何も答えていないときは印を出さない
 */
function StatusSwitch({
  value,
  statuses,
  disabled,
  onPick,
}: {
  value: AttendanceStatus | null;
  statuses: AttendanceStatus[];
  disabled: boolean;
  onPick: (status: AttendanceStatus) => void;
}) {
  const index = value ? statuses.indexOf(value) : -1;
  return (
    <div role="radiogroup" aria-label="自分の出欠" className="relative flex h-11 rounded-full bg-[var(--fill)] p-[3px]">
      {index >= 0 ? (
        <span
          aria-hidden
          className="glass-thumb absolute bottom-[3px] top-[3px] rounded-full transition-transform duration-[320ms] ease-[var(--ease-smooth)]"
          style={{
            left: 3,
            width: `calc((100% - 6px) / ${statuses.length})`,
            transform: `translateX(${index * 100}%)`,
          }}
        />
      ) : null}
      {statuses.map((status) => {
        const on = status === value;
        return (
          <button
            key={status}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onPick(status)}
            className={`relative z-10 flex-1 rounded-full text-[15px] transition-colors disabled:opacity-50 ${
              on ? "font-semibold" : "font-medium"
            }`}
          >
            {STATUS_WORD[status]}
          </button>
        );
      })}
    </div>
  );
}

/** 自分を一番上に、あとは 出席 → 遅刻・早退 → 欠席 → 未回答 の順 */
function sortForList(list: Participant[], me: string): Participant[] {
  const order: AttendanceBucket[] = ["present", "partial", "absent", "none"];
  return [...list].sort((a, b) => {
    if (a.userId === me) return -1;
    if (b.userId === me) return 1;
    return order.indexOf(attendanceBucket(a.status)) - order.indexOf(attendanceBucket(b.status));
  });
}

function describeError(error: { code?: string; message: string }): string {
  if (error.code === "42501") {
    return "この練習の参加対象ではないため登録できません。";
  }
  if (error.code === "23514") {
    return "遅刻・早退には時刻が必要です。";
  }
  return dbErrorMessage("登録できませんでした", error);
}

type People = { people: { userId: string; username: string }[]; error?: string };

/**
 * 公式練の参加者 (SPEC §6.4.2):
 * そのジャンルを1〜3ジャンに持ち、対象期に該当する全メンバー。OB は除く。
 *
 * コマの genre_id / target_generations は呼び出し側に渡していないので
 * ここで引き直す。窓を開いたときだけの1回なので、
 * 全画面ぶんのデータを常に持ち回るより安い。
 */
async function loadSlotParticipants(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  slotId: string,
  date: DateString,
): Promise<People> {
  const { data: slot, error: slotError } = await supabase
    .from("slots")
    .select("genre_id, target_generations")
    .eq("id", slotId)
    .maybeSingle();

  if (slotError || !slot) {
    return { people: [], error: "練習の情報を取得できませんでした。" };
  }
  const genreId = (slot as { genre_id: number | null }).genre_id;
  const generations = (slot as { target_generations: number[] | null })
    .target_generations;
  if (genreId === null) return { people: [] };

  return loadGenreParticipants(supabase, genreId, generations, date);
}

/**
 * スタ練の参加者 (SPEC §6.3.1 / v1.25)
 *
 * ジャンルと**対象期**の両方で絞る。公式練とまったく同じ条件で、
 * 違いは「どこから期を引くか」だけ。
 */
async function loadStudioParticipants(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  practiceId: string,
  genreId: number,
  date: DateString,
): Promise<People> {
  const { data, error } = await supabase
    .from("genre_practices")
    // showcase_id は 0045 から。列を名指しすると無い DB で読めなくなるので全部読む
    .select("*")
    .eq("id", practiceId)
    .maybeSingle();

  if (error || !data) {
    return { people: [], error: "スタ練の情報を取得できませんでした。" };
  }
  const practice = data as { target_generations: number[] | null; showcase_id?: string | null };
  return addChoreographers(
    supabase,
    practice.showcase_id,
    loadGenreParticipants(supabase, genreId, practice.target_generations, date),
  );
}

/** 空き申請のジャンル練の参加者。対象期は無く、ショーケースの枠に入っていればコレオも足す */
async function loadGenreClaimParticipants(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  claimId: string,
  genreId: number,
  date: DateString,
): Promise<People> {
  const people = loadGenreParticipants(supabase, genreId, null, date);
  const { data } = await supabase.from("claims").select("*").eq("id", claimId).maybeSingle();
  return addChoreographers(
    supabase,
    (data as { showcase_id?: string | null } | null)?.showcase_id,
    people,
  );
}

/** ほかのジャンルから入ったコレオも参加者に入れる (SPEC §3.10 / v1.97) */
async function addChoreographers(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  showcaseId: string | null | undefined,
  audience: Promise<People>,
): Promise<People> {
  const [people, choreographers] = await Promise.all([
    audience,
    loadShowcaseChoreographers(supabase, showcaseId),
  ]);
  if (people.error) return people;
  if (choreographers.error) {
    return { people: [], error: dbErrorMessage("コレオを取得できませんでした", choreographers.error) };
  }
  return { people: withChoreographers(people.people, choreographers.people) };
}

/** そのジャンルを1〜3ジャンに持つ現役 (SPEC §6.4.2)。条件は lib/genre-audience.ts に1つだけ置く */
async function loadGenreParticipants(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  genreId: number,
  generations: number[] | null,
  date: DateString,
): Promise<People> {
  return loadGenreAudience(supabase, genreId, generations, date);
}

/** ナンバー練の参加者: そのナンバーのメンバー。非メンバーには RLS が0件を返す */
async function loadNumberParticipants(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  numberEventId: string,
): Promise<People> {
  const { data: event, error: eventError } = await supabase
    .from("number_events")
    .select("number_id")
    .eq("id", numberEventId)
    .maybeSingle();

  if (eventError || !event) {
    return { people: [], error: "予定の情報を取得できませんでした。" };
  }

  return loadNumberMembersById(supabase, (event as { number_id: string }).number_id);
}

async function loadNumberMembersById(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  numberId: string,
): Promise<People> {
  const { data, error } = await supabase
    .from("number_members")
    .select("user_id, profiles(username)")
    .eq("number_id", numberId);

  if (error) {
    return { people: [], error: dbErrorMessage("メンバーを取得できませんでした", error) };
  }

  return {
    people: (
      (data ?? []) as { user_id: string; profiles: { username: string } | null }[]
    ).map((row) => ({
      userId: row.user_id,
      username: row.profiles?.username ?? "(不明)",
    })),
  };
}
