"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { CenterCard } from "@/components/CenterCard";
import { PeriodSummary, useGenerationPeriods } from "@/components/GenerationPeriods";
import {
  ErrorMessage,
  Segmented,
  actionButtonClass,
  mediumButtonClass,
  quietButtonClass,
} from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import { dbErrorMessage } from "@/lib/error-message";
import { useRoomById, useRooms } from "@/lib/rooms";
import { GENRES, GENRE_BY_ID, PRACTICE_WEEKDAYS } from "@/lib/constants";
import { formatGenerations, targetOn } from "@/lib/generation-periods";
import { findSplitReservations } from "@/lib/reservations";
import { isMissingRelation } from "@/lib/schema-errors";
import type { AvailabilityLookup } from "@/lib/scheduling/availability";
import {
  cellKey,
  nextPeriod,
  periodsFor,
  practiceDatesOfMonth,
  renumber,
  reservationsWithoutPeriod,
} from "@/lib/slot-grid";
import {
  SLOT_PRESET_MINUTES,
  SLOT_STATUS_LABELS,
  applySlotPreset,
  deriveMonthGenerations,
  generationsKey,
  invalidatedClaims,
  validateSlot,
  type SlotClaimInfo,
  type SlotDraft,
  type SlotInfo,
} from "@/lib/slots";
import { createClient } from "@/lib/supabase/client";
import {
  finalizeTimeInput,
  formatDateLabel,
  formatTimeRange,
  getWeekday,
  normalizeTimeInput,
  toMinutes,
} from "@/lib/time";
import type { DateString, SlotStatus } from "@/lib/types";

import { DayBoard } from "./DayBoard";
import {
  SlotGrid,
  type Brush,
  type PaintTarget,
  type PeriodEdit,
} from "./SlotGrid";
import { SlotTimes } from "./SlotTimes";
import { FEW_PEOPLE, slotPeople } from "./people";
import {
  useMonthReservations,
  type ReservationInfo,
} from "./useMonthReservations";
import { useSlotPeriods } from "./useSlotPeriods";

/**
 * Step2: コマ割りエディタ (SPEC.md §6.2 Step2 / v1.9)
 *
 * 予約枠(第1層)を公式練・空き・使用不可のコマ(第2層)に割る。
 *
 * 表示は2つ (v1.85。前は時間・場所・日ごと・表の4つ):
 *   **日ごと** … 1日1枚のカードに、建物ごとの部屋とコマを並べる (DayBoard)
 *   **表** … 折衝係が Excel で作っているコマ割り表と同じ形 (SlotGrid)
 * コマの時刻を1つだけ変える・予約枠を取り消すのは、コマを押した窓の「時刻を変える」から。
 *
 * 書き込みはブラウザから RLS 経由で直接行う (mod_slots が coordinator 以上を
 * 許可しているため)。検証は lib/slots.ts と DB の制約の二段構え。
 */

export function SlotStep({
  month,
  header,
  boardHidden = false,
  availability = null,
  answered = false,
  onTimesSaved,
  onPublish,
}: {
  month: DateString;
  /** もう希望を答えた人がいるか (コマの時間を変える前に確かめる) */
  answered?: boolean;
  /** コマの時間を変えた (自動の割り振りの候補を読み直す) */
  onTimesSaved?: () => void;
  /** 下の「公開へ進む」(v1.67。Figma D3)。下書きがあるときだけ出す (v1.85) */
  onPublish?: () => void;
  /** 表の上に置くもの (自動の割り振り。v1.47) */
  header?: React.ReactNode;
  /** 自動の割り振りの案を見ているあいだは、表を出さない (v1.85) */
  boardHidden?: boolean;
  /** 出られる人の数 (v1.47) */
  availability?: AvailabilityLookup | null;
}) {
  const roomById = useRoomById();
  const {
    reservations,
    generations,
    loading,
    error,
    reload,
    setError,
    applySlot,
    dropSlot,
  } = useMonthReservations(month);
  const rooms = useRooms();
  const periods = useSlotPeriods(month);
  const sectionNames = useMemo(
    () => [...new Set(rooms.map((room) => room.section))],
    [rooms],
  );
  const [view, setView] = useState<View>("board");
  /** 同じセルへの二重書き込みを止める。連打すると重なり制約に当たるため */
  const painting = useRef(new Set<string>());
  const [editing, setEditing] = useState<{
    reservation: ReservationInfo;
    draft: SlotDraft;
    /** 新規作成時に押した未割当区間。時刻欄は空で開くので、
     *  プリセットの起点と「この範囲で入力してください」の案内に使う */
    gap: { startTime: string; endTime: string };
  } | null>(null);
  const [pending, setPending] = useState(false);
  /** 元に戻すための記録。新しいものが後ろ (v1.85) */
  const [history, setHistory] = useState<PaintChange[][]>([]);

  // 公式練は月・水・木にしか入らないので既定でその3曜日だけ出す。
  // ただし他の曜日の枠にも「空き」コマを置きたい場合があるため隠しきらない
  const [practiceDaysOnly, setPracticeDaysOnly] = useState(true);
  // 予約の1つも無い建物・部屋は、表の列にも出さない (v1.85)
  const usedRooms = useMemo(() => {
    const ids = new Set(reservations.map((r) => r.roomId));
    return ids.size > 0 ? rooms.filter((room) => ids.has(room.id)) : rooms;
  }, [reservations, rooms]);
  const reservationDays = useMemo(
    () =>
      reservations.flatMap((r) => {
        const section = roomById.get(r.roomId)?.section;
        return section ? [{ date: r.date, section }] : [];
      }),
    [reservations, roomById],
  );
  const visibleReservations = practiceDaysOnly
    ? reservations.filter((r) => PRACTICE_WEEKDAYS.includes(getWeekday(r.date)))
    : reservations;
  const hiddenCount = reservations.length - visibleReservations.length;
  // コマの時間を読み終わるまでは、合うかどうか分からない
  const unfitReservations = periods.loading
    ? []
    : reservationsWithoutPeriod(visibleReservations, (r) =>
        periodsFor(periods.table, r.date, roomById.get(r.roomId)?.section ?? ""),
      );

  /**
   * 表の行になる日にち。
   *
   * 月・水・木は**予約が無くても出す** — Excel でも空の列を残しておき、
   * 「この日は取れなかった」ことが見えるようにしているため。
   * 「すべての曜日」では、それに加えて予約のある日を足す
   * (予約が無い日にコマは作れないので、空の行を30日ぶん並べても意味がない)。
   */
  const gridDates = useMemo(() => {
    const practice = practiceDatesOfMonth(month, PRACTICE_WEEKDAYS);
    if (practiceDaysOnly) return practice;
    const withReservations = reservations.map((r) => r.date);
    return [...new Set([...practice, ...withReservations])].sort();
  }, [month, practiceDaysOnly, reservations]);

  /**
   * 時間がつながっているのに分かれている予約枠 (v1.29.1)。
   *
   * 施設の予約ページが続きの枠を別行で出すことがあり、そのまま取り込むと
   * **境目をまたぐコマを置けなくなる** (どちらの枠にも収まらないため)。
   * 取込時にはまとめるようにしたが、既に入っているものはここから直す。
   */
  const splitGroups = useMemo(
    () => findSplitReservations(reservations),
    [reservations],
  );

  const derived = deriveMonthGenerations(
    reservations.flatMap((r) => r.slots),
  );
  const [monthGenerations, setMonthGenerations] = useState<number[] | null>(
    null,
  );

  // 月を切り替えたときと、保存後の再読込のたびに DB の値へ揃える。
  // 画面の選択が DB と食い違ったまま新規コマに使われるのを防ぐ
  const derivedKey = `${month}|${generationsKey(derived.value)}|${derived.mixed}`;
  useEffect(() => {
    setMonthGenerations(derived.value);
    // derivedKey に derived.value の内容が畳み込まれている
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [derivedKey]);

  // 0030 (v1.51) があれば対象期は期間で決まる (§6.2 Step2-3)。無い DB では月の対象期 (v1.9) のまま
  const generationPeriods = useGenerationPeriods();
  const periodMode = generationPeriods.available === true;
  /** その日の公式練に入る対象期。期間のときは DB のトリガも同じ値を入れる (画面の値は使われない) */
  const targetFor = (date: DateString) =>
    periodMode ? targetOn(generationPeriods.periods, date) : monthGenerations;

  const supabase = createClient();

  /**
   * この月の対象期を変える (SPEC §6.2 Step2-2 / v1.9)。
   * **その月の公式練コマすべてに即時反映する。** 対象期は月単位で決まるため。
   */
  async function toggleMonthGeneration(generation: number) {
    const current = monthGenerations ?? [];
    const next = current.includes(generation)
      ? current.filter((g) => g !== generation)
      : [...current, generation].sort((a, b) => b - a);
    const value = next.length > 0 ? next : null;

    setMonthGenerations(value);

    const ids = reservations
      .flatMap((r) => r.slots)
      .filter((s) => s.status === "genre")
      .map((s) => s.id);
    if (ids.length === 0) return; // まだコマが無い月。新規作成時に使われる

    setPending(true);
    setError(null);
    const { error: writeError } = await supabase
      .from("slots")
      .update({ target_generations: value })
      .in("id", ids);
    setPending(false);

    if (writeError) {
      setError(dbErrorMessage("対象期を保存できませんでした", writeError));
      return;
    }
    reload();
  }

  /**
   * 予約枠の取消 (SPEC §6.2 Step2-8 / v1.8.1)
   *
   * コマの削除と取消を **DB の関数1回** で行う (v1.32.5)。別々に書くと、
   * 途中で失敗したときに「コマだけ消えて枠は残る」状態になる。
   */
  async function cancelReservation(reservation: ReservationInfo) {
    const claims = reservation.slots.flatMap((slot) => slot.claims);
    const lines = [
      `${formatDateLabel(reservation.date)} ${roomById.get(reservation.roomId)?.name ?? ""}`,
      `${formatTimeRange(reservation.startTime, reservation.endTime)} の予約枠を取り消します。`,
    ];
    if (reservation.slots.length > 0) {
      lines.push(`\nこの枠のコマ ${reservation.slots.length}件も削除されます。`);
    }
    if (claims.length > 0) {
      lines.push(
        `\n以下の空き申請も取り消されます。本人に連絡してください:\n${formatClaimList(claims)}`,
      );
    }
    if (!await confirmAction(lines.join("\n"))) return;

    setPending(true);
    setError(null);

    const { error: cancelError } = await supabase.rpc("cancel_reservation", {
      p_id: reservation.id,
    });

    // 0023 を流していない DB では関数が無い (v1.49)。コマを先に消し、それから枠を取り消す (前のやり方)
    if (isMissingRelation(cancelError)) {
      const { error: slotsError } = await supabase
        .from("slots")
        .delete()
        .eq("reservation_id", reservation.id);
      if (slotsError) {
        setPending(false);
        setError(dbErrorMessage("コマを削除できませんでした", slotsError));
        return;
      }
      const { error: resvError } = await supabase
        .from("reservations")
        .update({ status: "cancelled" })
        .eq("id", reservation.id);
      setPending(false);
      if (resvError) {
        setError(dbErrorMessage("予約枠を取り消せませんでした (コマは削除済みです)", resvError));
        return;
      }
      reload();
      return;
    }

    setPending(false);
    if (cancelError) {
      setError(dbErrorMessage("予約枠を取り消せませんでした", cancelError));
      return;
    }
    reload();
  }

  async function saveSlot(reservation: ReservationInfo, draft: SlotDraft) {
    const check = validateSlot(reservation, reservation.slots, draft);
    if (!check.ok) {
      setError(check.message);
      return;
    }

    // 公開済の空きコマを変更するときは、成り立たなくなる申請を先に知らせる
    const existing = reservation.slots.find((s) => s.id === draft.id) ?? null;
    const doomed = existing
      ? invalidatedClaims(existing, {
          status: draft.status,
          startTime: draft.startTime,
          endTime: draft.endTime,
        })
      : [];
    if (doomed.length > 0 && !(await confirmClaimLoss(doomed))) return;

    setPending(true);
    setError(null);

    const payload = {
      start_time: draft.startTime,
      end_time: draft.endTime,
      status: draft.status,
      genre_id: draft.status === "genre" ? draft.genreId : null,
      // 公式練には期間 (v1.51) か月 (v1.9) の対象期を入れ、公式練でなくなったら消す。
      // コマ個別には選ばせない
      target_generations: draft.status === "genre" ? targetFor(reservation.date) : null,
    };

    const { error: writeError } = draft.id
      ? await supabase.from("slots").update(payload).eq("id", draft.id)
      : await supabase.from("slots").insert({
          ...payload,
          reservation_id: reservation.id,
          // date / room_id は予約枠から複製する (slots は表示のため非正規化して持つ)
          date: reservation.date,
          room_id: reservation.roomId,
        });

    setPending(false);
    if (writeError) {
      setError(describeSlotError(writeError));
      return;
    }
    setEditing(null);
    reload();
  }

  async function deleteSlot(slot: SlotInfo) {
    const doomed = invalidatedClaims(slot, null);
    if (doomed.length > 0 && !(await confirmClaimLoss(doomed))) return;
    if (
      doomed.length === 0 &&
      !await confirmAction(
        `${formatTimeRange(slot.startTime, slot.endTime)} のコマを削除しますか?`,
      )
    ) {
      return;
    }

    setPending(true);
    setError(null);
    const { error: deleteError } = await supabase
      .from("slots")
      .delete()
      .eq("id", slot.id);
    setPending(false);

    if (deleteError) {
      setError(dbErrorMessage("コマを削除できませんでした", deleteError));
      return;
    }
    setEditing(null);
    reload();
  }

  /**
   * 分かれている予約枠を1本につなげる (v1.29.1)。
   *
   * 1グループごとに DB の関数 `merge_reservations` を1回呼ぶ (v1.32.5)。
   * コマの付け替え・枠の延長・残りの枠の削除がまとめて成功するか、まとめて戻る。
   */
  /** merge_reservations (0023) を使わずに、コマを移す → 枠を伸ばす → 残りを消す */
  async function mergeStepByStep(survivorId: string, otherIds: string[], endTime: string) {
    const { error: moveError } = await supabase
      .from("slots")
      .update({ reservation_id: survivorId })
      .in("reservation_id", otherIds);
    if (moveError) return moveError;
    const { error: growError } = await supabase
      .from("reservations")
      .update({ end_time: endTime })
      .eq("id", survivorId);
    if (growError) return growError;
    const { error: dropError } = await supabase.from("reservations").delete().in("id", otherIds);
    return dropError;
  }

  async function mergeSplitReservations() {
    const lines = splitGroups.map((group) => {
      const last = group.reduce(
        (latest, r) =>
          toMinutes(r.endTime) > toMinutes(latest) ? r.endTime : latest,
        group[0].endTime,
      );
      return `・${formatDateLabel(group[0].date)} ${roomById.get(group[0].roomId)?.name ?? ""} ${formatTimeRange(group[0].startTime, last)}`;
    });
    if (
      !await confirmAction(
        `次の予約枠を1本につなげます。\n\n${lines.join("\n")}\n\n入っているコマと空き申請はそのまま残ります。`,
      )
    ) {
      return;
    }

    setPending(true);
    setError(null);

    for (const group of splitGroups) {
      const sorted = [...group].sort(
        (a, b) => toMinutes(a.startTime) - toMinutes(b.startTime),
      );
      const survivor = sorted[0];
      const others = sorted.slice(1);
      const endTime = sorted.reduce(
        (latest, r) =>
          toMinutes(r.endTime) > toMinutes(latest) ? r.endTime : latest,
        survivor.endTime,
      );
      let { error: mergeError } = await supabase.rpc("merge_reservations", {
        p_survivor: survivor.id,
        p_others: others.map((r) => r.id),
        p_end_time: endTime,
      });
      // 0023 を流していない DB では関数が無い (v1.49)。同じ手順を順に行う (前のやり方)
      if (isMissingRelation(mergeError)) {
        mergeError = await mergeStepByStep(survivor.id, others.map((r) => r.id), endTime);
      }
      if (mergeError) {
        setPending(false);
        setError(dbErrorMessage("予約枠をつなげませんでした", mergeError));
        reload();
        return;
      }
    }

    setPending(false);
    reload();
  }

  /**
   * 表のセルを1つ書き換える (SPEC §6.2 Step2 / v1.28)。
   *
   * コマの時間は表の行が決めているので、時刻の入力は要らない。
   * **押した瞬間に保存する。** 1か月ぶんで数十セル触るので、
   * セルごとに窓を開いて「保存」を押させると手数が倍以上になる。
   *
   * 失敗したときだけ月ぶんを読み直す。成功時は手元の1コマだけ差し替える。
   */
  async function paint(targets: PaintTarget[], brush: Brush) {
    // 横に結合したセルは複数の部屋を指す。**順に片付ける** —
    // 同時に投げると、失敗したときにどこまで進んだのか分からなくなる
    const changes: PaintChange[] = [];
    let undoable = true;
    for (const target of targets) {
      const result = await paintOne(target, brush);
      if (result === "lost") undoable = false;
      else if (result) changes.push(result);
    }
    // 申請や公開済みのコマが消えた変更は、戻しても元どおりにならない。
    // その前の分だけ戻せると順番が合わなくなるので、記録ごと空にする
    if (!undoable) setHistory([]);
    else if (changes.length > 0) setHistory((prev) => [...prev, changes].slice(-50));
  }

  /** 最後に置いた (なぞった) 分を元に戻す */
  async function undo() {
    const changes = history.at(-1);
    if (!changes) return;
    setHistory((prev) => prev.slice(0, -1));
    for (const { target, before } of [...changes].reverse()) {
      const { date, room, period } = target;
      const reservation = reservations.find(
        (r) =>
          r.date === date &&
          r.roomId === room.id &&
          toMinutes(r.startTime) <= toMinutes(period.startTime) &&
          toMinutes(r.endTime) >= toMinutes(period.endTime),
      );
      const now =
        reservation?.slots.find((s) => s.startTime === period.startTime && s.endTime === period.endTime) ?? null;
      if (!reservation || (!now && !before)) continue;
      await paintOne(
        { ...target, cell: { ...target.cell, slot: now, reservationId: reservation.id, overlapping: [] } },
        !before
          ? { kind: "clear" }
          : before.status === "genre" && before.genreId !== null
            ? { kind: "genre", genreId: before.genreId }
            : { kind: before.status === "unavailable" ? "unavailable" : "open" },
      );
    }
  }
  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      void undoRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  /**
   * 区切りの合わない古いコマを片付ける (v1.29.2)。
   *
   * コマの時間を後から変えると必ず出る。**黙って消さない** —
   * 中身は折衝係が置いた公式練で、空き申請がぶら下がっていることもある。
   */
  async function clearLeftovers(
    leftovers: SlotInfo[],
    key: string,
  ): Promise<boolean> {
    if (leftovers.length === 0) return true;

    const claims = leftovers.flatMap((slot) => slot.claims);
    const lines = leftovers.map((slot) => `・${describeSlot(slot)}`).join("\n");
    const message =
      claims.length > 0
        ? `この時間には区切りの合わない古いコマが${leftovers.length}件あります。\n\n${lines}\n\n置き換えると次の空き申請も取り消されます。本人に連絡してください:\n${formatClaimList(claims)}`
        : `この時間には区切りの合わない古いコマが${leftovers.length}件あります。\n\n${lines}\n\n消して置き換えますか?`;
    if (!await confirmAction(message)) return false;

    painting.current.add(key);
    const { error: deleteError } = await supabase
      .from("slots")
      .delete()
      .in(
        "id",
        leftovers.map((slot) => slot.id),
      );
    painting.current.delete(key);

    if (deleteError) {
      setError(dbErrorMessage("古いコマを消せませんでした", deleteError));
      reload();
      return false;
    }
    setError(null);
    for (const slot of leftovers) dropSlot(slot.id);
    return true;
  }

  /**
   * 変えたら前の中身を返す (元に戻すため)。変わらなければ null、
   * 戻せない変更 (申請・公開済み・区切りの合わないコマが消えた) は "lost"
   */
  async function paintOne(target: PaintTarget, brush: Brush): Promise<PaintChange | "lost" | null> {
    const { date, room, period, cell } = target;
    const key = cellKey(date, room.id, period.position);
    if (painting.current.has(key)) return null;

    // 消す
    if (brush.kind === "clear") {
      // ぴったりのコマが無くても、重なっている古いコマがあれば片付ける
      if (!cell.slot) {
        const cleared = cell.overlapping.length > 0 && (await clearLeftovers(cell.overlapping, key));
        return cleared ? "lost" : null;
      }
      const doomed = invalidatedClaims(cell.slot, null);
      if (doomed.length > 0 && !(await confirmClaimLoss(doomed))) return null;

      painting.current.add(key);
      const { error: deleteError } = await supabase
        .from("slots")
        .delete()
        .eq("id", cell.slot.id);
      painting.current.delete(key);

      if (deleteError) {
        setError(dbErrorMessage("コマを削除できませんでした", deleteError));
        reload();
        return null;
      }
      setError(null);
      dropSlot(cell.slot.id);
      return doomed.length > 0 || cell.slot.published ? "lost" : { target, before: cell.slot };
    }

    const status: SlotStatus = brush.kind === "genre" ? "genre" : brush.kind;
    const genreId = brush.kind === "genre" ? brush.genreId : null;

    // 同じ内容なら触らない。塗り重ねても書き込みが走らないように
    if (
      cell.slot &&
      cell.slot.status === status &&
      cell.slot.genreId === genreId
    ) {
      return null;
    }

    const payload = {
      start_time: period.startTime,
      end_time: period.endTime,
      status,
      genre_id: genreId,
      // 期間 (v1.51) か月 (v1.9) の対象期。公式練でなくなったら消す
      target_generations: status === "genre" ? targetFor(date) : null,
    };

    if (cell.slot) {
      const doomed = invalidatedClaims(cell.slot, {
        status,
        startTime: period.startTime,
        endTime: period.endTime,
      });
      if (doomed.length > 0 && !(await confirmClaimLoss(doomed))) return null;

      const slotId = cell.slot.id;
      const reservationId = reservations.find((r) =>
        r.slots.some((slot) => slot.id === slotId),
      )?.id;
      if (!reservationId) {
        reload();
        return null;
      }

      painting.current.add(key);
      const { error: writeError } = await supabase
        .from("slots")
        .update(payload)
        .eq("id", slotId);
      painting.current.delete(key);

      if (writeError) {
        setError(describeSlotError(writeError));
        reload();
        return null;
      }
      setError(null);
      applySlot(reservationId, {
        ...cell.slot,
        startTime: period.startTime,
        endTime: period.endTime,
        status,
        genreId,
        targetGenerations: payload.target_generations,
      });
      return doomed.length > 0 ? "lost" : { target, before: cell.slot };
    }

    if (!cell.reservationId) return null; // 予約が無いセルは押せない

    // **重なっている古いコマを先に片付ける。** 残したまま insert すると
    // 排他制約に当たって「重なっています」とだけ言われ、何が邪魔なのか
    // 分からない (コマの時間を変えた月では必ず起きる)
    if (!(await clearLeftovers(cell.overlapping, key))) return null;

    painting.current.add(key);
    const { data, error: writeError } = await supabase
      .from("slots")
      .insert({
        ...payload,
        reservation_id: cell.reservationId,
        // date / room_id は予約枠から複製する (slots は表示のため非正規化して持つ)
        date,
        room_id: room.id,
      })
      .select("id")
      .single();
    painting.current.delete(key);

    if (writeError || !data) {
      setError(
        writeError ? describeSlotError(writeError) : "コマを作れませんでした。",
      );
      reload();
      return null;
    }
    setError(null);
    applySlot(cell.reservationId, {
      id: (data as { id: string }).id,
      startTime: period.startTime,
      endTime: period.endTime,
      status,
      genreId,
      targetGenerations: payload.target_generations,
      published: false,
      claims: [],
    });
    return cell.overlapping.length > 0 ? "lost" : { target, before: null };
  }

  const fewSlots = visibleReservations.flatMap((reservation) =>
    reservation.slots.filter((slot) => {
      const people = slotPeople(availability, reservation.date, slot);
      return people !== null && people < FEW_PEOPLE;
    }),
  );
  const hasDraft = reservations.some((r) => r.slots.some((slot) => slot.status === "genre" && !slot.published));

  /** コマを押した窓の「時刻を変える」。表の行と違う時刻にも置ける */
  function editTime(target: PaintTarget) {
    const { cell, date, room, period } = target;
    const slot = cell.slot ?? cell.overlapping[0] ?? null;
    const reservation = reservations.find((r) =>
      slot ? r.slots.some((s) => s.id === slot.id) : r.id === cell.reservationId && r.date === date && r.roomId === room.id,
    );
    if (!reservation) return;
    const { startTime, endTime } = slot ?? period;
    setError(null);
    setEditing({
      reservation,
      gap: { startTime, endTime },
      draft: {
        id: slot?.id ?? null,
        startTime,
        endTime,
        status: slot?.status ?? "genre",
        genreId: slot?.genreId ?? null,
      },
    });
  }

  /** コマの時間に合わない予約。予約の時間いっぱいのコマを作るか、予約ごと取り消す */
  function editReservation(reservation: ReservationInfo) {
    const { startTime, endTime } = reservation;
    setError(null);
    setEditing({
      reservation,
      gap: { startTime, endTime },
      draft: { id: null, startTime, endTime, status: "genre", genreId: null },
    });
  }

  if (boardHidden) return <>{header}</>;

  return (
    <div className={`space-y-4 ${onPublish && hasDraft ? "pb-24" : ""}`}>
      {header}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="w-48">
          <Segmented
            label="表示"
            value={view}
            onChange={setView}
            options={[
              { value: "board", label: "日ごと" },
              { value: "grid", label: "表" },
            ]}
          />
        </div>
        <WeekdayFilter
          practiceDaysOnly={practiceDaysOnly}
          hiddenCount={hiddenCount}
          onChange={setPracticeDaysOnly}
          disabled={pending}
        />
        <button
          type="button"
          disabled={history.length === 0 || pending}
          onClick={() => void undo()}
          className={`${quietButtonClass} -mr-4 ml-auto`}
        >
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3" />
          </svg>
          <span className="ml-1.5">元に戻す</span>
        </button>
      </div>

      {view === "board" && fewSlots.length > 0 ? (
        <button
          type="button"
          onClick={() =>
            document.querySelector("[data-few]")?.scrollIntoView({ behavior: "smooth", block: "center" })
          }
          className="flex w-full items-center gap-3 rounded-[14px] bg-[var(--cell)] px-4 py-3 text-left text-[15px] active:opacity-70"
        >
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden className="shrink-0 text-[var(--danger-fg)]">
            <path d="M10 2.5 18.5 17h-17Z" fill="currentColor" />
            <path d="M10 8v4.2" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="10" cy="14.6" r="1" fill="white" />
          </svg>
          <span className="flex-1">人が少ないコマが{fewSlots.length}つ</span>
          <span className="text-[var(--muted)]">見る ›</span>
        </button>
      ) : null}

      <ErrorMessage>{error ?? periods.error ?? generationPeriods.error}</ErrorMessage>

      <SplitReservationNotice
        groups={splitGroups}
        roomName={(roomId) => roomById.get(roomId)?.name ?? "?"}
        disabled={pending}
        onMerge={mergeSplitReservations}
      />

      <UnfitReservations
        reservations={unfitReservations}
        roomName={(roomId) => roomById.get(roomId)?.name ?? "?"}
        disabled={pending}
        onSelect={editReservation}
      />

      {view === "board" ? (
        reservations.length === 0 ? (
          <p className="rounded-2xl bg-[var(--cell)] px-4 py-8 text-center text-sm text-[var(--muted)]">
            {loading ? "読み込み中…" : "この月の予約枠はありません"}
          </p>
        ) : (
          <DayBoard
            dates={gridDates}
            rooms={usedRooms}
            table={periods.table}
            reservations={reservations}
            disabled={pending}
            availability={availability}
            onPaint={paint}
            onEditTime={editTime}
          />
        )
      ) : (
        <>
          {reservations.length === 0 ? (
            <p className="rounded-2xl bg-[var(--cell)] px-4 py-3 text-center text-sm text-[var(--muted)]">
              {loading
                ? "読み込み中…"
                : "この月の予約枠はありません"}
            </p>
          ) : null}

          <SlotGrid
            availability={availability}
            dates={gridDates}
            rooms={usedRooms}
            table={periods.table}
            reservations={reservations}
            disabled={pending}
            onPaint={paint}
            onSavePeriods={(edits: PeriodEdit[]) => {
              void periods.saveOverrides(edits, periods.table.base);
            }}
            onChangeRowCount={(date, delta) => {
              void periods.changeRowCount(date, sectionNames, (list) =>
                delta > 0
                  ? [...list, nextPeriod(list)]
                  : renumber(list.slice(0, Math.max(list.length - 1, 1))),
              );
            }}
          />
        </>
      )}

      {/*
        対象期とコマの時間は月に1度決めれば済むので、畳んでおく (v1.45)。
        表のじゃまにならないよう、下に置く (v1.85)
      */}
      <details className="group rounded-2xl bg-[var(--cell)] px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
          <span>対象期とコマの時間</span>
          <span aria-hidden className="text-[var(--muted)] transition-transform group-open:rotate-90">›</span>
        </summary>
        <div className="mt-3 space-y-4">
        {periodMode ? (
          <PeriodSummary periods={generationPeriods.periods} month={month} />
        ) : generationPeriods.available === false ? (
          <MonthGenerationPicker
            candidates={generations}
            value={monthGenerations}
            genreSlotCount={derived.count}
            mixed={derived.mixed}
            disabled={pending || loading}
            onToggle={toggleMonthGeneration}
          />
        ) : null}
        <SlotTimes
          month={month}
          days={reservationDays}
          periods={periods}
          answered={answered}
          disabled={pending}
          onSaved={() => onTimesSaved?.()}
        />
        </div>
      </details>

      {editing ? (
        <SlotEditor
          reservation={editing.reservation}
          initial={editing.draft}
          gap={editing.gap}
          target={targetFor(editing.reservation.date)}
          fromPeriods={periodMode}
          disabled={pending}
          onSave={(draft) => saveSlot(editing.reservation, draft)}
          onCancelReservation={() => {
            const reservation = editing.reservation;
            setEditing(null);
            void cancelReservation(reservation);
          }}
          onDelete={() => {
            const slot = editing.reservation.slots.find(
              (s) => s.id === editing.draft.id,
            );
            if (slot) deleteSlot(slot);
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {onPublish && hasDraft ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
          <div className="flex justify-center">
            <button
              type="button"
              onClick={onPublish}
              disabled={pending}
              className={`${actionButtonClass} pointer-events-auto shadow-lg`}
            >
              公開へ進む
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 分かれている予約枠の知らせ (SPEC §6.2 Step2 / v1.29.1)
 *
 * **黙ってつながない。** 予約枠は「施設から借りた事実」で、勝手に形を
 * 変えてよいものではない。ただ、分かれたままだと境目をまたぐコマを
 * 置けないので、理由と直し方をその場に出す。
 */
function SplitReservationNotice({
  groups,
  roomName,
  disabled,
  onMerge,
}: {
  groups: ReservationInfo[][];
  roomName: (roomId: number) => string;
  disabled: boolean;
  onMerge: () => void;
}) {
  if (groups.length === 0) return null;

  return (
    <section className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-[var(--cell)] px-4 py-3">
      <details className="group min-w-0 flex-1 text-[15px]">
        <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          続いた時間の予約が分かれています({groups.length}件){" "}
          <span aria-hidden className="inline-block text-[var(--muted)] transition-transform group-open:rotate-90">›</span>
        </summary>
        <ul className="mt-2 space-y-0.5 text-[13px] text-[var(--muted)] tabular-nums">
          {groups.map((group, index) => (
            <li key={index}>
              {formatDateLabel(group[0].date)} {roomName(group[0].roomId)}{" "}
              {group.map((r) => formatTimeRange(r.startTime, r.endTime)).join(" + ")}
            </li>
          ))}
        </ul>
      </details>
      <button type="button" disabled={disabled} onClick={onMerge} className={mediumButtonClass}>
        1本につなげる
      </button>
    </section>
  );
}

/**
 * コマの時間に合わない予約 (SPEC §6.2 Step2-8 / v1.90)
 *
 * 日ごとにも表にも押せるセルが無い。ここから開けないと、読み取りミスの予約を取り消せない。
 * まだ割り振っていない月は何十件にもなるので、件数だけ出して畳んでおく。
 */
function UnfitReservations({
  reservations,
  roomName,
  disabled,
  onSelect,
}: {
  reservations: ReservationInfo[];
  roomName: (roomId: number) => string;
  disabled: boolean;
  onSelect: (reservation: ReservationInfo) => void;
}) {
  if (reservations.length === 0) return null;

  return (
    <details className="group rounded-2xl bg-[var(--cell)]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 px-4 text-[15px] [&::-webkit-details-marker]:hidden">
        コマの時間に合わない予約({reservations.length}件)
        <span aria-hidden className="inline-block text-[var(--muted)] transition-transform group-open:rotate-90">›</span>
      </summary>
      <ul>
        {reservations.map((reservation) => (
          <li key={reservation.id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSelect(reservation)}
              className="flex min-h-11 w-full items-center gap-3 px-4 text-left text-[15px] active:opacity-70 disabled:opacity-40"
            >
              <span className="min-w-0 flex-1 truncate tabular-nums">
                {formatDateLabel(reservation.date)} {formatTimeRange(reservation.startTime, reservation.endTime)}{" "}
                {roomName(reservation.roomId)}
              </span>
              <span aria-hidden className="text-[var(--muted)]">›</span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * 表示の切り替え (SPEC §6.2 Step2 / v1.28・v1.85)
 */
/** 日ごと (既定。v1.85) / 表 */
type View = "board" | "grid";

/** 置く前の中身。before が null なら、まだ何も置いていなかった */
interface PaintChange {
  target: PaintTarget;
  before: SlotInfo | null;
}

/**
 * 曜日の絞り込み (SPEC §6.2 Step2-1 / v1.9.1)
 *
 * 公式練は月・水・木にしか入らないので既定でその3曜日だけ出す。
 * ただし**隠している件数を必ず出す**こと。金土日の予約枠にも「空き」コマを
 * 置いて個人練に開放できるので、「無い」のではなく「隠れている」と分かる
 * 必要がある。
 */
function WeekdayFilter({
  practiceDaysOnly,
  hiddenCount,
  onChange,
  disabled,
}: {
  practiceDaysOnly: boolean;
  hiddenCount: number;
  onChange: (value: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {(
        [
          { value: true, label: "月・水・木" },
          { value: false, label: hiddenCount > 0 ? `すべての曜日 +${hiddenCount}` : "すべての曜日" },
        ] as const
      ).map((option) => (
        <button
          key={String(option.value)}
          type="button"
          disabled={disabled}
          onClick={() => onChange(option.value)}
          aria-pressed={practiceDaysOnly === option.value}
          className={`rounded-full px-3 py-1.5 text-sm transition-colors disabled:opacity-40 ${
            practiceDaysOnly === option.value
              ? "bg-[var(--primary)] font-semibold text-[var(--primary-fg)]"
              : "bg-[var(--fill)]"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * この月の対象期 (SPEC §6.2 Step2-2 / v1.9)
 *
 * 選び直すとその月の公式練コマすべてに即時反映される。
 * 何件に効くのかを必ず出す (押してから気付くのでは遅いため)。
 */
function MonthGenerationPicker({
  candidates,
  value,
  genreSlotCount,
  mixed,
  disabled,
  onToggle,
}: {
  candidates: number[];
  value: number[] | null;
  genreSlotCount: number;
  mixed: boolean;
  disabled: boolean;
  onToggle: (generation: number) => void;
}) {
  const selected = value ?? [];

  return (
    <section className="space-y-2 rounded-2xl bg-[var(--cell)] p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold">この月の対象期</h3>
        <span className="text-xs text-[var(--muted)]">
          {selected.length === 0 ? "全期" : `${selected.join("・")}期`}
        </span>
      </div>

      {candidates.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">登録者がいません</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {candidates.map((generation) => {
            const on = selected.includes(generation);
            return (
              <button
                key={generation}
                type="button"
                disabled={disabled}
                onClick={() => onToggle(generation)}
                aria-pressed={on}
                className={`rounded-full px-3 py-1.5 text-sm transition-colors disabled:opacity-40 ${
                  on
                    ? "bg-[var(--primary)] font-semibold text-[var(--primary-fg)]"
                    : "bg-[var(--fill)]"
                }`}
              >
                {generation}期
              </button>
            );
          })}
        </div>
      )}

      <p className="text-xs text-[var(--muted)]">
        変えると、この月の公式練 {genreSlotCount}件にすぐ反映されます。
      </p>

      {mixed ? (
        <p className="rounded-lg bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-fg)]">
          この月にはコマごとに異なる対象期が設定されています。
          上で選び直すと全部が揃います。
        </p>
      ) : null}
    </section>
  );
}

/** 確認ダイアログに出すコマの説明。「18:50〜19:30 LOCK」 */
function describeSlot(slot: SlotInfo): string {
  const genre = slot.genreId != null ? GENRE_BY_ID.get(slot.genreId)?.code : null;
  return `${formatTimeRange(slot.startTime, slot.endTime)} ${genre ?? SLOT_STATUS_LABELS[slot.status]}`;
}

function formatClaimList(claims: SlotClaimInfo[]): string {
  return claims
    .map((c) => `・${c.username} ${formatTimeRange(c.startTime, c.endTime)}`)
    .join("\n");
}

/** SPEC §6.2 Step3: 続行時は申請者名を表示して手動連絡を促す */
function confirmClaimLoss(claims: SlotClaimInfo[]): Promise<boolean> {
  return confirmAction(
    `この変更で次の空き申請が取り消されます。本人に連絡してください:\n\n${formatClaimList(claims)}`,
  );
}

/** DB 側の制約に当たったときに、原因の分かる日本語にする */
function describeSlotError(error: { code?: string; message: string }): string {
  if (error.code === "23P01") {
    return "同じ予約枠の中でコマの時間が重なっています。画面を再読み込みして確かめてください。";
  }
  if (error.code === "23514") {
    return "コマの内容が正しくありません(時刻の前後、または公式練のジャンルが未設定)。";
  }
  return dbErrorMessage("保存できませんでした", error);
}

function SlotEditor({
  reservation,
  initial,
  gap,
  target,
  fromPeriods,
  disabled,
  onSave,
  onDelete,
  onCancelReservation,
  onClose,
}: {
  reservation: ReservationInfo;
  initial: SlotDraft;
  /** 押した未割当区間 (既存コマの編集ならそのコマの範囲) */
  gap: { startTime: string; endTime: string };
  /** 公式練にしたときに入る対象期 */
  target: number[] | null;
  /** 期間で決まる (v1.51)。false なら月の設定 (v1.9) */
  fromPeriods: boolean;
  disabled: boolean;
  onSave: (draft: SlotDraft) => void;
  onDelete: () => void;
  /** 予約枠ごと取り消す (前はタイムラインの行にあった) */
  onCancelReservation: () => void;
  onClose: () => void;
}) {
  const roomById = useRoomById();
  const [draft, setDraft] = useState<SlotDraft>(initial);

  const check = validateSlot(reservation, reservation.slots, draft);
  const cell =
    "w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm outline-none focus:border-[var(--foreground)]";

  function applyPreset(minutes: number) {
    setDraft((prev) => ({
      ...prev,
      ...applySlotPreset(
        reservation,
        reservation.slots,
        prev,
        gap.startTime,
        minutes,
      ),
    }));
  }

  return (
    <CenterCard
      title={draft.id ? "コマを直す" : "コマを作る"}
      label="コマを直す"
      onClose={onClose}
    >
      <p className="mt-0.5 text-[14px] text-[var(--muted)] tabular-nums">{`${formatDateLabel(reservation.date)} ${roomById.get(reservation.roomId)?.name ?? ""}・予約 ${formatTimeRange(reservation.startTime, reservation.endTime)}`}</p>
      <div className="mt-4 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <input
              aria-label="開始時刻"
              value={draft.startTime}
              inputMode="numeric"
              disabled={disabled}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  startTime: normalizeTimeInput(e.target.value),
                }))
              }
              onBlur={(e) =>
                setDraft((p) => ({
                  ...p,
                  startTime: finalizeTimeInput(e.target.value),
                }))
              }
              className={cell}
            />
            <span className="text-sm">〜</span>
            <input
              aria-label="終了時刻"
              value={draft.endTime}
              inputMode="numeric"
              disabled={disabled}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  endTime: normalizeTimeInput(e.target.value),
                }))
              }
              onBlur={(e) =>
                setDraft((p) => ({
                  ...p,
                  endTime: finalizeTimeInput(e.target.value),
                }))
              }
              className={cell}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {SLOT_PRESET_MINUTES.map((minutes) => (
              <button
                key={minutes}
                type="button"
                disabled={disabled}
                onClick={() => applyPreset(minutes)}
                className="rounded-lg bg-[var(--fill)] px-3 py-1.5 text-xs font-medium text-[var(--tint)]"
              >
                {minutes}分
              </button>
            ))}
          </div>
          {draft.id ? null : (
            <p className="text-xs text-[var(--muted)]">
              空き {formatTimeRange(gap.startTime, gap.endTime)}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <p className="text-sm font-medium">状態</p>
          <div className="flex gap-2">
            {(Object.keys(SLOT_STATUS_LABELS) as SlotStatus[]).map((status) => (
              <button
                key={status}
                type="button"
                disabled={disabled}
                onClick={() => setDraft((p) => ({ ...p, status }))}
                aria-pressed={draft.status === status}
                className={`flex-1 rounded-lg px-2 py-2 text-sm transition-colors ${
                  draft.status === status
                    ? "bg-[var(--primary)] font-semibold text-[var(--primary-fg)]"
                    : "bg-[var(--fill)]"
                }`}
              >
                {SLOT_STATUS_LABELS[status]}
              </button>
            ))}
          </div>
        </div>

        {draft.status === "genre" ? (
          <>
            <label className="block">
              <span className="text-sm font-medium">ジャンル</span>
              <select
                className={`${cell} mt-1`}
                value={draft.genreId ?? ""}
                disabled={disabled}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    genreId: e.target.value ? Number(e.target.value) : null,
                  }))
                }
              >
                <option value="">選んでください</option>
                {GENRES.map((genre) => (
                  <option key={genre.id} value={genre.id}>
                    {genre.code}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-xs text-[var(--muted)]">
              対象期は <strong>{formatGenerations(target)}</strong> になります
              {fromPeriods ? "" : "(この月の設定。変更は画面上部から)"}
            </p>
          </>
        ) : null}

        {/* 開いた直後の空欄で赤字を出さない。片方でも空なら「まだ入力途中」
            とみなし、両方埋まってから検証結果を見せる */}
        {draft.startTime.trim() && draft.endTime.trim() && !check.ok ? (
          <p role="alert" className="text-sm font-medium text-[var(--danger-fg)]">
            {check.message}
          </p>
        ) : null}

        <div className="flex flex-col items-center gap-1 pt-1">
          <button type="button" disabled={disabled || !check.ok} onClick={() => onSave(draft)} className={actionButtonClass}>
            保存
          </button>
          <div className="flex flex-wrap justify-center">
            {draft.id ? (
              <button type="button" disabled={disabled} onClick={onDelete} className={dangerTextClass}>
                このコマを消す
              </button>
            ) : null}
            <button type="button" disabled={disabled} onClick={onCancelReservation} className={dangerTextClass}>
              予約ごと取り消す
            </button>
          </div>
        </div>
      </div>
    </CenterCard>
  );
}

const dangerTextClass =
  "inline-flex h-11 items-center px-4 text-[15px] font-medium text-[var(--danger-solid)] active:opacity-60 disabled:opacity-40";
