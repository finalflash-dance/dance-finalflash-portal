"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { AttendanceSheet } from "@/components/AttendanceSheet";
import { ShowcaseSection } from "@/components/ShowcaseSection";
import {
  ErrorMessage,
  buttonClass,
  inputClass,
  mediumButtonClass,
  secondaryButtonClass,
  smallButtonClass,
  smallDestructiveButtonClass,
} from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import { formatSpanRange, spansMidnight } from "@/lib/day-span";
import { dbErrorMessage } from "@/lib/error-message";
import {
  canEditShowcasePractice,
  type Showcase,
  type ShowcasePerson,
  type ShowcaseViewer,
} from "@/lib/showcases";
import { createClient } from "@/lib/supabase/client";
import { showToast } from "@/lib/toast";
import {
  finalizeTimeInput,
  formatDateLabel,
  normalizeDateInput,
  normalizeTimeInput,
  todayInTokyo,
} from "@/lib/time";

/**
 * スタ練の設定 (SPEC.md §6.3.1 / v1.23 / v1.58)
 *
 * 公式練とは別に、ジャンルの有志がスタジオを取って行う練習と、
 * 学内の空き枠から申請されたジャンル練を統合表示する。
 *
 * 直せる・取り消せるのは登録/申請した本人だけ。ただしショーケースの枠 (§3.10 / v1.97) に
 * 入った練習は、部門長・コレオ・3役なら誰が足したものでも扱える。
 */

export interface StudioPractice {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  place: string;
  note: string | null;
  /** null = 期を問わない。公式練 (slots.target_generations) と同じ約束 (v1.25) */
  targetGenerations: number[] | null;
  createdBy: string;
  createdByName: string;
  /** 外部スタジオのスタ練か学内空き申請か */
  source?: "studio" | "claim";
  /** ショーケースの枠 (0045)。入っていなければ null */
  showcaseId?: string | null;
}

/** 書き込みが0件で返ったとき。開いているあいだにコレオから外れた・先に消されたなど */
const NOT_EDITABLE =
  "変えられませんでした。先に消されたか、権限が変わっています。画面を更新してください。";

export function StudioPracticeSection({
  genreCode,
  genreId,
  practices,
  generations,
  currentUserId,
  member = true,
  showcases = null,
  leads = [],
  viewer,
  tour = false,
}: {
  genreCode: string;
  genreId: number;
  /** このジャンルのスタ練 (今日以降) */
  practices: StudioPractice[];
  /** 対象期の候補 (現役に実在する期。新しい順) */
  generations: number[];
  currentUserId: string;
  /** 自分のジャンルか。false (ほかのジャンルのコレオ・部門長) は枠の練習だけ足せる */
  member?: boolean;
  /** このジャンルのショーケースの枠。null = 0045 の無い DB (欄を出さない) */
  showcases?: Showcase[] | null;
  /** このジャンルの部門長 */
  leads?: ShowcasePerson[];
  viewer: ShowcaseViewer;
  /** 初回ツアーの吹き出しを付ける欄か (並んだ欄の最初だけ) */
  tour?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  /** 編集中のスタ練。null なら新規 (v1.25) */
  const [editing, setEditing] = useState<StudioPractice | null>(null);
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [place, setPlace] = useState("");
  const [note, setNote] = useState("");
  /** null = 全期対象。公式練と同じ約束 */
  const [targets, setTargets] = useState<number[] | null>(null);
  /** 入れるショーケースの枠。null = 枠に入れない */
  const [showcaseId, setShowcaseId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 出欠管理窓を開いているスタ練 (v1.24)。行をタップして開く */
  const [attending, setAttending] = useState<StudioPractice | null>(null);
  const attendingShowcase = showcases?.find((s) => s.id === attending?.showcaseId);

  const today = todayInTokyo();
  const editable = (showcases ?? []).filter((s) => canEditShowcasePractice(viewer, s, today));
  const showcaseById = new Map((showcases ?? []).map((s) => [s.id, s]));
  // 枠に入れない練習は、そのジャンルの人の自分の練習だけ
  const canBePlain = member && (editing === null || editing.createdBy === currentUserId);
  const chosen = showcaseId ? showcaseById.get(showcaseId) : undefined;
  const afterPerformance = chosen !== undefined && date > chosen.performanceDate;

  /** その練習を直す・消すボタンを出すか。RLS (0045) と同じ条件 */
  function canEdit(practice: StudioPractice): boolean {
    if (!practice.showcaseId) return practice.createdBy === currentUserId;
    // 枠に入っていても、部屋を押さえた本人は申請を取り消せる
    if (practice.source === "claim" && practice.createdBy === currentUserId) return true;
    return editable.some((s) => s.id === practice.showcaseId);
  }

  const valid =
    !afterPerformance &&
    (canBePlain || showcaseId !== null) &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) &&
    // 終了が開始以前なら翌日まで (§6.3 / v1.21)。同じ時刻だけ通さない
    startTime !== endTime &&
    place.trim().length > 0;

  function reset() {
    setDate("");
    setStartTime("");
    setEndTime("");
    setPlace("");
    setNote("");
    setTargets(null);
    setShowcaseId(null);
    setEditing(null);
    setOpen(false);
  }

  function startNew() {
    setError(null);
    // ほかのジャンルの人は枠に入れるしかないので、最初から選んでおく
    setShowcaseId(member ? null : (editable[0]?.id ?? null));
    setOpen(true);
  }

  /** 既存の内容を欄に載せて開く (v1.25) */
  function startEdit(practice: StudioPractice) {
    setError(null);
    setEditing(practice);
    setDate(practice.date);
    setStartTime(practice.startTime);
    setEndTime(practice.endTime);
    setPlace(practice.place);
    setNote(practice.note ?? "");
    setTargets(practice.targetGenerations);
    setShowcaseId(practice.showcaseId ?? null);
    setOpen(true);
  }

  /** 期を1つ切り替える。全部外したら「全期」に戻す (公式練と同じ扱い) */
  function toggleGeneration(generation: number) {
    setTargets((prev) => {
      if (prev === null) {
        // 全期対象から1つだけ外す = その期以外を選んだ状態にする
        return generations.filter((g) => g !== generation);
      }
      const next = prev.includes(generation)
        ? prev.filter((g) => g !== generation)
        : [...prev, generation];
      return next.length === 0 || next.length === generations.length
        ? null
        : next;
    });
  }

  async function save() {
    setPending(true);
    setError(null);
    const supabase = createClient();
    const payload = {
      date,
      start_time: startTime,
      end_time: endTime,
      place: place.trim(),
      note: note.trim() || null,
      target_generations: targets,
      // 0045 の無い DB には列が無いので送らない
      ...(showcases ? { showcase_id: showcaseId } : {}),
    };
    // RLS が genre_id = 自分のジャンル (枠に入れるなら、その枠を扱えること) と
    // created_by = auth.uid() を要求する。ここで genreId を渡しても、他ジャンルには書けない
    const { data: written, error: writeError } = editing
      ? await supabase
          .from("genre_practices")
          .update(payload)
          .eq("id", editing.id)
          .select("id")
      : await supabase.from("genre_practices").insert({
          ...payload,
          genre_id: genreId,
          created_by: currentUserId,
        }).select("id");
    setPending(false);
    if (writeError) {
      setError(
        dbErrorMessage(`${editing ? "変更" : "登録"}できませんでした`, writeError),
      );
      return;
    }
    if (!written?.length) {
      setError(NOT_EDITABLE);
      return;
    }
    showToast(editing ? "スタ練を変更しました" : `${genreCode}スタ練を登録しました`);
    reset();
    router.refresh();
  }

  async function remove(practice: StudioPractice) {
    if (
      !await confirmAction(
        `${formatDateLabel(practice.date)} ${formatSpanRange(
          practice.startTime,
          practice.endTime,
        )} のスタ練を削除しますか?\n${genreCode}の全員のカレンダーから消えます。`,
      )
    ) {
      return;
    }
    setPending(true);
    setError(null);
    const supabase = createClient();
    const { data: deleted, error: deleteError } = await supabase
      .from("genre_practices")
      .delete()
      .eq("id", practice.id)
      .select("id");
    setPending(false);
    if (deleteError || !deleted?.length) {
      setError(deleteError ? dbErrorMessage("削除できませんでした", deleteError) : NOT_EDITABLE);
      return;
    }
    showToast("スタ練を削除しました");
    router.refresh();
  }

  async function removeClaim(practice: StudioPractice) {
    if (
      !await confirmAction(
        `${formatDateLabel(practice.date)} ${formatSpanRange(
          practice.startTime,
          practice.endTime,
        )} の申請を取り消しますか?${
          practice.createdBy === currentUserId ? "" : `\n${practice.createdByName} の申請です。`
        }`,
      )
    ) {
      return;
    }
    setPending(true);
    setError(null);
    const supabase = createClient();
    const { data: deleted, error: deleteError } = await supabase
      .from("claims")
      .delete()
      .eq("id", practice.id)
      .select("id");
    setPending(false);
    if (deleteError || !deleted?.length) {
      setError(deleteError ? dbErrorMessage("取消できませんでした", deleteError) : NOT_EDITABLE);
      return;
    }
    showToast("申請を取り消しました");
    router.refresh();
  }

  return (
    <section className="space-y-2" data-tour={tour ? "studio" : undefined}>
      <h2 className="text-[15px] font-bold">{genreCode}スタ練</h2>

      {showcases ? (
        <ShowcaseSection
          genreCode={genreCode}
          genreId={genreId}
          showcases={showcases}
          leads={leads}
          viewer={viewer}
        />
      ) : null}

      <ErrorMessage>{error}</ErrorMessage>

      {practices.length > 0 ? (
        <ul className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--cell)]">
          {practices.map((practice) => {
            const isClaim = practice.source === "claim";
            const showcase = practice.showcaseId
              ? showcaseById.get(practice.showcaseId)
              : undefined;
            return (
              <li key={practice.id} className="flex items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAttending(practice);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="flex flex-wrap items-center gap-x-1.5 text-[16px] leading-[22px]">
                    <span className="font-semibold">
                      {formatDateLabel(practice.date)}
                    </span>
                    <span className="tabular-nums">
                      {formatSpanRange(practice.startTime, practice.endTime)}
                    </span>
                    {isClaim ? (
                      <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-semibold text-[var(--tint)]">
                        空き申請
                      </span>
                    ) : null}
                  </p>
                  {showcase ? (
                    <p className="truncate text-[14px] font-semibold leading-[20px]">
                      {showcase.name}
                    </p>
                  ) : null}
                  <p className="truncate text-[14px] leading-[20px] text-[var(--muted)]">
                    {[practice.place, practice.note].filter(Boolean).join("・")}
                    {`(${practice.createdByName})`}
                  </p>
                  {practice.targetGenerations ? (
                    <p className="text-[14px] leading-[20px] text-[var(--muted)]">
                      対象: {practice.targetGenerations.join("・")}期
                    </p>
                  ) : null}
                </button>
                {/* 直せる・消せるのは登録/申請した本人と、枠の部門長・コレオ・3役。RLS も同じ条件 */}
                {canEdit(practice) ? (
                  isClaim ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => removeClaim(practice)}
                      className={`${smallDestructiveButtonClass} shrink-0`}
                    >
                      申請取消
                    </button>
                  ) : (
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => startEdit(practice)}
                        className={smallButtonClass}
                      >
                        編集
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => remove(practice)}
                        className={smallDestructiveButtonClass}
                      >
                        削除
                      </button>
                    </div>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {open ? (
        <div className="space-y-2 rounded-xl bg-[var(--cell)] p-3">
          {editable.length > 0 ? (
            <div role="group" aria-label="ショーケース">
              <span className="text-[15px] font-medium">ショーケース</span>
              <div className="mt-1 flex flex-wrap gap-1">
                {[
                  ...(canBePlain ? [{ id: null, name: "なし" }] : []),
                  ...editable.map((s) => ({ id: s.id as string | null, name: s.name })),
                ].map((option) => {
                  const on = showcaseId === option.id;
                  return (
                    <button
                      key={option.id ?? "none"}
                      type="button"
                      disabled={pending}
                      aria-pressed={on}
                      onClick={() => setShowcaseId(option.id)}
                      className={`rounded-full border px-3 py-1 text-[13px] ${
                        on
                          ? "border-[var(--primary)] bg-[var(--primary)] font-bold text-[var(--primary-fg)]"
                          : "border-[var(--border)] text-[var(--muted)]"
                      }`}
                    >
                      {option.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <label className="block">
            <span className="text-[15px] font-medium">日付</span>
            <input
              value={date}
              placeholder="20260910"
              inputMode="numeric"
              disabled={pending}
              onChange={(e) => setDate(normalizeDateInput(e.target.value))}
              onBlur={(e) => setDate(normalizeDateInput(e.target.value))}
              className={inputClass}
            />
          </label>

          {afterPerformance ? (
            <p className="text-[13px] text-[var(--danger-fg)]">
              {chosen.name}の本番({formatDateLabel(chosen.performanceDate)})より後の日付です。
            </p>
          ) : null}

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
          {spansMidnight(startTime, endTime) &&
          /^\d{2}:\d{2}$/.test(startTime) &&
          /^\d{2}:\d{2}$/.test(endTime) ? (
            <p className="rounded-lg bg-[var(--surface)] px-3 py-2 text-[13px]">
              日をまたぐ予定として登録します (
              {formatSpanRange(startTime, endTime)})
            </p>
          ) : null}

          <label className="block">
            <span className="text-[15px] font-medium">場所</span>
            <input
              value={place}
              placeholder="例: スタジオ○○"
              disabled={pending}
              onChange={(e) => setPlace(e.target.value)}
              className={inputClass}
            />
          </label>

          {/*
            対象期 (v1.25)。公式練と同じ約束で、**既定は全期**。
            「1年生だけの基礎練」のような回を立てられるようにするためで、
            普段は触らない想定なので既定のまま進めても登録できる
          */}
          <div>
            <span className="text-[15px] font-medium">対象の期</span>
            <div className="mt-1 flex flex-wrap gap-1">
              {generations.map((generation) => {
                const on = targets === null || targets.includes(generation);
                return (
                  <button
                    key={generation}
                    type="button"
                    disabled={pending}
                    onClick={() => toggleGeneration(generation)}
                    aria-pressed={on}
                    className={`rounded-full border px-3 py-1 text-[13px] ${
                      on
                        ? "border-[var(--primary)] bg-[var(--primary)] font-bold text-[var(--primary-fg)]"
                        : "border-[var(--border)] text-[var(--muted)]"
                    }`}
                  >
                    {generation}期
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block">
            <span className="text-[15px] font-medium">メモ(任意)</span>
            <input
              value={note}
              placeholder="例: 振り入れ"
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
            {pending
              ? "保存中…"
              : editing
                ? "この内容に変更する"
                : // 押すと誰に届くかをボタンの文字で伝える (説明文は置かない。§12 / v1.33)
                  `${genreCode}の${targets === null ? "全員" : `${targets.join("・")}期`}のカレンダーに出す`}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={reset}
            className={`${mediumButtonClass} w-full`}
          >
            やめる
          </button>
        </div>
      ) : member || editable.length > 0 ? (
        <button type="button" onClick={startNew} className={secondaryButtonClass}>
          スタ練の日程を追加する
        </button>
      ) : null}

      <Link
        href="/"
        className="flex items-center justify-between rounded-xl bg-[var(--cell)] px-3.5 py-2.5 text-[14px] font-semibold text-[var(--tint)] active:opacity-70"
      >
        <span>学内の空き枠から申請する</span>
        <span aria-hidden>›</span>
      </Link>

      {attending ? (
        <AttendanceSheet
          target={
            attending.source === "claim"
              ? {
                  kind: "claim",
                  id: attending.id,
                  usageType: "genre",
                  genreId,
                  ownerId: attending.createdBy,
                }
              : {
                  kind: "studioPractice",
                  id: attending.id,
                  genreId,
                }
          }
          title={
            attending.source === "claim"
              ? `${attendingShowcase?.name ?? `${genreCode}練`}(空き申請)`
              : attendingShowcase
                ? `${attendingShowcase.name}(スタ練)`
                : `${genreCode}スタ練`
          }
          date={attending.date}
          startTime={attending.startTime}
          endTime={attending.endTime}
          location={attending.place}
          note={attending.note}
          currentUserId={currentUserId}
          onClose={() => setAttending(null)}
        />
      ) : null}

      {practices.length === 0 && !open ? (
        <p className="text-[13px] text-[var(--muted)]">
          今後のスタ練はありません
        </p>
      ) : null}
    </section>
  );
}
