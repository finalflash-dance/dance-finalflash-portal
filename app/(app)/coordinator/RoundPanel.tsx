"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ErrorMessage, GroupHeader, actionButtonClass, groupClass, quietButtonClass } from "@/components/ui";
import { RulesButton } from "@/components/RulesSheet";
import { confirmAction } from "@/lib/confirm";
import type { ScheduleRound } from "@/lib/scheduling/round";
import type { PlanInput } from "@/lib/scheduling/types";
import { createClient } from "@/lib/supabase/client";
import { showToast } from "@/lib/toast";
import { addDays, addMonths, daysBetween, endOfMonth, formatDateLabel, parseDate, todayInTokyo } from "@/lib/time";
import type { DateString } from "@/lib/types";

import { DraftDoneContext, PlanPanel } from "../schedule/ScheduleClient";
import { datePillClass } from "./SheetFields";
import { SlotTimes } from "./SlotTimes";
import { useSlotPeriods } from "./useSlotPeriods";

/**
 * 折衝の「希望を集める」と、割り振りの上の「自動で割り振る」(SPEC.md §6.2 / v1.47)
 *
 * どちらも**表で選んでいる月**の予約枠と回答を使う。読み込みは画面の上 (CoordinatorClient) で
 * 1回だけ行い、手順のボタンの数にも使う。
 */

export interface MonthPlan {
  round: ScheduleRound | null;
  input: PlanInput | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

/** その月の日程調整の回と、割り振りの入力 (予約枠・名簿・回答) */
export function useMonthPlan(month: DateString, demo?: { round: ScheduleRound; input: PlanInput }): MonthPlan {
  const [round, setRound] = useState<ScheduleRound | null>(null);
  const [input, setInput] = useState<PlanInput | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 月を続けて変えると、前の月の返事があとから届くことがある。最後に頼んだものだけ使う (v1.85)
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const ticket = ++latest.current;
    // 見本 (Supabase の無い環境) は決まった月だけ
    if (demo) {
      const hit = demo.round.month === month;
      setRound(hit ? demo.round : null);
      setInput(hit ? demo.input : null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const res = await fetch(`/api/schedule/input?month=${month}`, { cache: "no-store" }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (ticket !== latest.current) return;
    setLoading(false);
    if (!res?.ok) {
      setError(body?.error ?? "希望を読み込めませんでした。");
      return;
    }
    setRound(body.round);
    setInput(body.input);
  }, [month, demo]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { round, input, loading, error, reload };
}

/** 受付中か (締め切っていない・締切の日を過ぎていない) */
export function isAccepting(round: ScheduleRound | null): boolean {
  return round?.status === "open" && todayInTokyo() <= round.deadline;
}

/** 締切の既定は前の月の15日。過ぎていれば1週間後。ただしその月の前日を越えない (v1.45) */
function defaultDeadline(month: DateString): DateString {
  const today = todayInTokyo();
  const lastDay = addDays(month, -1);
  const candidate = addDays(addMonths(month, -1), 14);
  const picked = candidate >= today ? candidate : addDays(today, 7);
  return picked > lastDay ? lastDay : picked;
}

/** 希望を集める (日程調整) */
export function RoundStep({
  month,
  plan,
  demo,
  days,
  onNext,
  onImport,
}: {
  month: DateString;
  plan: MonthPlan;
  demo: boolean;
  /** 予約のある日と建物 (コマの時間を決めるため) */
  days: readonly { date: DateString; section: string }[];
  /** 割り振りへ */
  onNext: () => void;
  /** 予約を入れるへ */
  onImport: () => void;
}) {
  const { round, input, loading } = plan;
  const periods = useSlotPeriods(month);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deadline, setDeadline] = useState<string>(() => defaultDeadline(month));
  useEffect(() => setDeadline(round?.deadline ?? defaultDeadline(month)), [month, round?.deadline]);

  const monthLabel = `${parseDate(month).month}月`;
  const today = todayInTokyo();
  const lastDay = addDays(month, -1);
  const monthStarted = today >= month;
  const slots = input?.candidates.length ?? 0;
  const accepting = isAccepting(round);
  // 見本 (Supabase の無い環境) には保存する先が無いので、決まっているものとして進める
  const timesReady = demo || periods.saved;

  async function start() {
    if (
      !(await confirmAction({
        message: `${monthLabel}の希望を集めます。締切は ${formatDateLabel(deadline as DateString)} です。現役全員にお知らせと通知が届きます。`,
        confirmLabel: "集める",
      }))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch("/api/schedule/rounds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ month, deadline }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setError(body?.error ?? "始められませんでした。");
      return;
    }
    showToast(`${monthLabel}の希望を集め始めました`);
    await plan.reload();
  }

  /** 締め切る・受付を戻す・締切を変える。うまくいったら true */
  async function patch(change: { status?: "open" | "closed"; deadline?: string }, done: string): Promise<boolean> {
    if (!round) return false;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/schedule/rounds/${round.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(change),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setError(body?.error ?? "変えられませんでした。");
      return false;
    }
    showToast(done);
    await plan.reload();
    return true;
  }

  async function closeAndNext() {
    if (demo) return onNext();
    if (
      !(await confirmAction({
        message: `${monthLabel}の希望の受付を締め切ります。締め切ったあとは回答を変えられません。`,
        confirmLabel: "締め切る",
      }))
    ) {
      return;
    }
    if (await patch({ status: "closed" }, "受付を締め切りました")) onNext();
  }

  if (loading || periods.loading) {
    return <div className="h-40 animate-pulse rounded-2xl bg-[var(--cell)]" aria-busy="true" />;
  }

  if (slots === 0) {
    return (
      <div className="space-y-4 text-center">
        <ErrorMessage>{plan.error}</ErrorMessage>
        <p className="rounded-2xl bg-[var(--cell)] px-4 py-8 text-[15px] text-[var(--muted)]">
          {monthLabel}の予約はまだありません
        </p>
        <button type="button" onClick={onImport} className={actionButtonClass}>
          予約を入れる
        </button>
      </div>
    );
  }

  const times = demo ? null : (
    <SlotTimes
      month={month}
      days={days}
      periods={periods}
      answered={(round?.answeredCount ?? 0) > 0}
      disabled={busy}
      onSaved={() => void plan.reload()}
    />
  );

  if (!round) {
    return (
      <div className="space-y-6">
        <ErrorMessage>{error ?? plan.error ?? periods.error}</ErrorMessage>
        {times}
        {monthStarted || demo ? (
          <p className="rounded-2xl bg-[var(--cell)] px-4 py-8 text-center text-[15px] text-[var(--muted)]">
            {monthLabel}の希望は集めていません
          </p>
        ) : timesReady ? (
          <section>
            <GroupHeader>募集</GroupHeader>
            <div className={groupClass}>
              <p className="flex min-h-[52px] items-center justify-between gap-3 px-4 text-[17px]">
                聞くコマ
                <span className="text-[var(--muted)] tabular-nums">{slots}コマ</span>
              </p>
              <label className="flex min-h-[52px] items-center justify-between gap-3 px-4 text-[17px]">
                締切
                <input
                  type="date"
                  value={deadline}
                  min={today}
                  max={lastDay}
                  onChange={(e) => setDeadline(e.target.value)}
                  className={datePillClass}
                />
              </label>
            </div>
            <div className="mt-5 flex justify-center">
              <button type="button" onClick={() => void start()} disabled={busy || !deadline} className={actionButtonClass}>
                {busy ? "始めています…" : "希望を集める"}
              </button>
            </div>
          </section>
        ) : null}
        {timesReady ? (
          <div className="flex justify-center">
            <button type="button" onClick={onNext} className={quietButtonClass}>
              集めずに割り振る
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  const daysLeft = daysBetween(today, round.deadline);
  return (
    <div className="space-y-6">
      <ErrorMessage>{error ?? plan.error ?? periods.error}</ErrorMessage>

      <section className="space-y-4 rounded-[20px] bg-[var(--cell)] p-5" aria-label={`${monthLabel}の希望`}>
        <p className="flex items-baseline gap-1.5 tabular-nums">
          <span className="text-[44px] font-bold leading-none">{round.answeredCount}</span>
          <span className="text-[20px] font-semibold text-[var(--muted)]">/ {round.memberCount}人</span>
          <span className="ml-auto text-[15px] text-[var(--muted)]">
            {accepting ? (daysLeft === 0 ? "今日まで" : `あと${daysLeft}日`) : "締め切りました"}
          </span>
        </p>
        <div
          className="h-2 overflow-hidden rounded-full bg-[var(--fill)]"
          role="progressbar"
          aria-label="回答した人"
          aria-valuenow={round.answeredCount}
          aria-valuemax={round.memberCount}
        >
          <div
            className="h-full rounded-full bg-[var(--tint-solid)] transition-[width] duration-300"
            style={{ width: `${round.memberCount ? (round.answeredCount / round.memberCount) * 100 : 0}%` }}
          />
        </div>
        {input ? <GenreAnswerBreakdown input={input} /> : null}
      </section>

      <div className={groupClass}>
        {input ? <UnansweredMembers input={input} /> : null}
        {demo || !accepting ? null : (
          <label className="flex min-h-[52px] items-center justify-between gap-3 px-4 text-[17px]">
            締切
            <input
              type="date"
              value={deadline}
              min={today}
              max={lastDay}
              disabled={busy}
              onChange={(e) => setDeadline(e.target.value)}
              // 日付の欄は選んでいる途中でも値が変わるので、欄を離れたときに保存する
              onBlur={() => {
                if (deadline && deadline !== round.deadline && deadline >= today && deadline <= lastDay) {
                  void patch({ deadline }, `締切を ${formatDateLabel(deadline as DateString)} に変えました`);
                } else {
                  setDeadline(round.deadline);
                }
              }}
              className={datePillClass}
            />
          </label>
        )}
      </div>

      {times}

      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          disabled={busy}
          onClick={accepting ? () => void closeAndNext() : onNext}
          className={actionButtonClass}
        >
          {accepting ? "締め切って割り振る" : "割り振る"}
        </button>
        {!demo && round.status === "closed" && today <= round.deadline ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void patch({ status: "open" }, "受付を戻しました")}
            className={quietButtonClass}
          >
            受付を戻す
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** まだ答えていない人 (v1.85)。声をかける相手が分かるように、1ジャンごとに名前を出す */
function UnansweredMembers({ input }: { input: PlanInput }) {
  const waiting = input.members.filter((m) => Object.keys(input.answers[m.id] ?? {}).length === 0);
  if (waiting.length === 0) return null;
  const groups = input.genres
    .map((genre) => ({ code: genre.code, names: waiting.filter((m) => m.genres[0] === genre.id).map((m) => m.name) }))
    .filter((group) => group.names.length > 0);
  return (
    <details className="group">
      <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 text-[17px] [&::-webkit-details-marker]:hidden">
        まだ答えていない人
        <span className="flex items-center gap-2 text-[var(--muted)] tabular-nums">
          {waiting.length}人
          <span aria-hidden className="transition-transform group-open:rotate-90">›</span>
        </span>
      </summary>
      <dl className="space-y-2 px-4 pb-4 text-[15px]">
        {groups.map((group) => (
          <div key={group.code} className="flex gap-3">
            <dt className="w-20 shrink-0 font-semibold">{group.code}</dt>
            <dd className="min-w-0 flex-1 text-[var(--muted)]">{group.names.join("、")}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/**
 * 1ジャンごとの回答の数 (v1.53)。
 * 答えていない人が多いジャンルは、割り振りで人数が少なく見積もられる
 */
function GenreAnswerBreakdown({ input }: { input: PlanInput }) {
  const rows = input.genres
    .map((genre) => {
      const members = input.members.filter((m) => m.genres[0] === genre.id);
      const answered = members.filter((m) => Object.keys(input.answers[m.id] ?? {}).length > 0).length;
      return { code: genre.code, total: members.length, answered };
    })
    .filter((row) => row.total > 0);
  if (rows.length === 0) return null;
  return (
    <ul aria-label="1ジャンごとの回答" className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
      {rows.map((row) => {
        const ratio = row.total ? row.answered / row.total : 0;
        return (
          <li key={row.code} className="rounded-xl bg-[var(--background)] px-2 py-1.5">
            <span className="flex items-baseline justify-between gap-1 text-[12px]">
              <b>{row.code}</b>
              <span className="tabular-nums text-[var(--muted)]">
                {row.answered}/{row.total}
              </span>
            </span>
            <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[var(--fill)]">
              <span
                className="block h-full rounded-full"
                style={{
                  width: `${ratio * 100}%`,
                  backgroundColor: ratio < 0.5 ? "var(--status-absent-solid)" : "var(--tint-solid)",
                }}
              />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** その月のまだ公開していないコマの数。数えられなければ null */
async function countDrafts(month: DateString): Promise<number | null> {
  const { count, error } = await createClient()
    .from("slots")
    .select("id", { count: "exact", head: true })
    .eq("published", false)
    .gte("date", month)
    .lte("date", endOfMonth(month));
  return error ? null : count;
}

/** 案を作れるコマがあるか */
export function canAutoAllocate(plan: MonthPlan): boolean {
  return (plan.input?.candidates.length ?? 0) > 0;
}

/** 割り振りの上の「自動で割り振る」。押すと案を作る欄が開く */
export function AutoAllocate({
  month,
  plan,
  open,
  onOpenChange,
  onDrafted,
}: {
  month: DateString;
  plan: MonthPlan;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDrafted: () => void;
}) {
  const { round, input, loading } = plan;
  if (loading || !input || !canAutoAllocate(plan)) return null;

  // 日程調整をしていない月は名ばかりの回で開く (全員 ○ として計算。v1.45)
  const planRound: ScheduleRound = round ?? {
    id: "",
    month,
    deadline: addDays(month, -1),
    status: "closed",
    answeredCount: 0,
    memberCount: input.members.length,
    answeredByMe: false,
  };

  return (
    <section className="space-y-3" aria-label="自動の割り振り">
      <div className="flex flex-wrap items-center justify-between gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className={`${quietButtonClass} -ml-4`}
      >
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z" />
          <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" />
        </svg>
        <span className="ml-1.5">{open ? "手で割り振る" : "自動で割り振る"}</span>
      </button>
        <RulesButton />
      </div>
      {open ? (
        <DraftDoneContext.Provider
          value={() => {
            onOpenChange(false);
            onDrafted();
          }}
        >
          <div className="mx-auto max-w-3xl">
            <PlanPanel input={input} round={planRound} showStats={false} countDrafts={() => countDrafts(month)} />
          </div>
        </DraftDoneContext.Provider>
      ) : null}
    </section>
  );
}
