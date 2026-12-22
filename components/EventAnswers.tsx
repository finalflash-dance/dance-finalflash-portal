"use client";

import { useCallback, useEffect, useState } from "react";

import { ErrorMessage, GroupHeader, groupClass } from "@/components/ui";
import { dbErrorMessage } from "@/lib/error-message";
import { EVENT_ANSWERS, groupEventAnswers, type EventAnswer } from "@/lib/event-answers";
import { useCanWrite } from "@/lib/role";
import { isMissingRelation } from "@/lib/schema-errors";
import { createClient } from "@/lib/supabase/client";
import type { EventAnswerStatus } from "@/lib/types";

/**
 * イベントの出席 (SPEC.md §6.7.1)
 *
 * イベントの詳細の窓の下に置く。**OB/OG を含めて、そのイベントが見える人は誰でも答えられる**
 * (ダウ「イベント毎の出席連絡をOB含め誰でもできるように」)。答えは押した瞬間に保存し、
 * 別の答えを押すと変わる。終わったイベントは結果だけを出す。
 */
export function EventAnswers({
  eventId,
  currentUserId,
  closed,
}: {
  eventId: string;
  currentUserId: string;
  /** 終わったイベント。答えは変えられない */
  closed: boolean;
}) {
  const canWrite = useCanWrite();
  // null = 読み込み中 / "unavailable" = 0043 の表が無い DB (欄ごと出さない)
  const [answers, setAnswers] = useState<EventAnswer[] | "unavailable" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<EventAnswerStatus | null>(null);
  const [open, setOpen] = useState<EventAnswerStatus | null>(null);

  const load = useCallback(async () => {
    const { data, error: loadError } = await createClient()
      .from("circle_event_answers")
      .select("user_id, status, profiles(username)")
      .eq("event_id", eventId);
    if (isMissingRelation(loadError)) {
      setAnswers("unavailable");
      return;
    }
    if (loadError) {
      setError(dbErrorMessage("出席を取得できませんでした", loadError));
      return;
    }
    setAnswers(
      (
        (data ?? []) as unknown as {
          user_id: string;
          status: EventAnswerStatus;
          profiles: { username: string } | null;
        }[]
      ).map((row) => ({
        userId: row.user_id,
        username: row.profiles?.username ?? "(不明)",
        status: row.status,
      })),
    );
  }, [eventId]);

  useEffect(() => {
    load();
  }, [load]);

  async function save(status: EventAnswerStatus) {
    setPending(status);
    setError(null);
    const { error: saveError } = await createClient()
      .from("circle_event_answers")
      .upsert(
        {
          event_id: eventId,
          user_id: currentUserId,
          status,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "event_id,user_id" },
      );
    if (saveError) setError(dbErrorMessage("出席を保存できませんでした", saveError));
    else await load();
    setPending(null);
  }

  if (answers === "unavailable") return null;
  const canAnswer = canWrite && !closed;
  const groups = groupEventAnswers(answers ?? []);
  if (!canAnswer && groups.length === 0 && !error) return null;
  // 押した瞬間に印を動かす。保存できなければ元の答えに戻る
  const mine = pending ?? answers?.find((a) => a.userId === currentUserId)?.status ?? null;
  const index = EVENT_ANSWERS.findIndex((answer) => answer.status === mine);

  return (
    <section aria-label="出席">
      <GroupHeader>出席</GroupHeader>
      {canAnswer ? (
        <div
          role="radiogroup"
          aria-label="自分の出席"
          className="relative flex h-11 rounded-full bg-[var(--fill)] p-[3px]"
        >
          {index >= 0 ? (
            <span
              aria-hidden
              className="glass-thumb absolute bottom-[3px] top-[3px] rounded-full transition-transform duration-[320ms] ease-[var(--ease-smooth)]"
              style={{
                left: 3,
                width: `calc((100% - 6px) / ${EVENT_ANSWERS.length})`,
                transform: `translateX(${index * 100}%)`,
              }}
            />
          ) : null}
          {EVENT_ANSWERS.map(({ status, label }) => (
            <button
              key={status}
              type="button"
              role="radio"
              aria-checked={status === mine}
              disabled={answers === null || pending !== null}
              onClick={() => save(status)}
              className={`relative z-10 flex-1 rounded-full text-[15px] ${
                status === mine ? "font-semibold" : "font-medium"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {groups.length > 0 ? (
        <ul className={`${groupClass} ${canAnswer ? "mt-2.5" : ""}`}>
          {groups.map((group) => {
            const expanded = open === group.status;
            return (
              <li key={group.status}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : group.status)}
                  className="flex min-h-11 w-full items-center gap-2 px-4 text-left text-[16px] active:bg-[var(--fill)]"
                >
                  <span className="flex-1">{group.label}</span>
                  <span className="tabular-nums text-[var(--muted)]">{group.people.length}人</span>
                  <span
                    aria-hidden
                    className={`text-[17px] text-[var(--muted)] transition-transform duration-200 ${
                      expanded ? "rotate-90" : ""
                    }`}
                  >
                    ›
                  </span>
                </button>
                {expanded ? (
                  <p className="px-4 pb-3 text-[14px] leading-relaxed text-[var(--muted)]">
                    {group.people.map((person) => (
                      <span key={person.userId} className="mr-3 inline-block">
                        {person.username}
                      </span>
                    ))}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {error ? (
        <div className="mt-2.5">
          <ErrorMessage>{error}</ErrorMessage>
        </div>
      ) : null}
    </section>
  );
}
