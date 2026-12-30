"use client";

import { useEffect, useRef, useState } from "react";

import { MemberPicker, type PickerPerson } from "@/components/MemberPicker";
import { Sheet } from "@/components/Sheet";
import {
  ErrorMessage,
  Field,
  Segmented,
  buttonClass,
  destructiveButtonClass,
  groupClass,
  inputClass,
} from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import { GENRES, isActiveMember } from "@/lib/constants";
import { splitMemberName } from "@/lib/member-name";
import {
  showcaseEventLabel,
  undecidedGenreIds,
  upcomingShowcaseEvents,
  type ShowcaseEvent,
  type ShowcaseEventKind,
} from "@/lib/showcase-events";
import type { ShowcasePerson } from "@/lib/showcases";
import { formatDateLabel, isValidDateString, normalizeDateInput, todayInTokyo } from "@/lib/time";

import type { AdminUser } from "./AdminClient";

/** 行事ごとのコレオ (SPEC.md §3.10 / §6.5 / v1.97)。リマインドからもここへ来る */
export function ShowcaseEventsSection({
  initialEvents,
  users,
  onError,
  onNotice,
}: {
  initialEvents: ShowcaseEvent[];
  users: AdminUser[];
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
}) {
  const [events, setEvents] = useState(initialEvents);
  const [editing, setEditing] = useState<{
    kind: ShowcaseEventKind;
    event: ShowcaseEvent | null;
  } | null>(null);
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    if (window.location.hash === "#choreographers") {
      section.current?.scrollIntoView({ block: "center" });
    }
  }, []);

  return (
    <section ref={section} id="choreographers" className="scroll-mt-24 space-y-3">
      <h2 className="text-[17px] font-semibold">コレオ</h2>
      <ul className={groupClass}>
        {upcomingShowcaseEvents(events, todayInTokyo()).map((row) => {
          const undecided = undecidedGenreIds(row.event).length;
          return (
            <li key={row.kind}>
              <button
                type="button"
                onClick={() => setEditing(row)}
                className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left active:bg-[var(--fill)]"
              >
                <span className="w-24 shrink-0 text-[16px]">{showcaseEventLabel(row.kind)}</span>
                <span className="min-w-0 flex-1 truncate text-right text-[15px] text-[var(--muted)]">
                  {row.event
                    ? `${formatDateLabel(row.event.performanceDate)}・${GENRES.length - undecided}/${GENRES.length} 決定`
                    : "未定"}
                </span>
                <span aria-hidden className="text-[18px] text-[var(--muted)]">›</span>
              </button>
            </li>
          );
        })}
      </ul>

      {editing ? (
        <EventSheet
          key={editing.kind}
          kind={editing.kind}
          event={editing.event}
          people={users
            .filter((user) => isActiveMember(user.role))
            .map((user) => ({
              userId: user.userId,
              username: user.username,
              mainGenreId: user.mainGenreId,
            }))}
          onClose={() => setEditing(null)}
          onSaved={(next, notice, warning) => {
            if (next) setEvents(next);
            setEditing(null);
            onNotice(notice);
            onError(
              warning ?? (next ? null : "最新の内容を読めませんでした。画面を更新してください。"),
            );
          }}
        />
      ) : null}
    </section>
  );
}

interface GenreDraft {
  skipped: boolean;
  choreographers: ShowcasePerson[];
}

/** 1つの行事の、本番の日と9ジャンルのコレオを決める窓 */
function EventSheet({
  kind,
  event,
  people,
  onClose,
  onSaved,
}: {
  kind: ShowcaseEventKind;
  event: ShowcaseEvent | null;
  people: PickerPerson[];
  onClose: () => void;
  onSaved: (next: ShowcaseEvent[] | null, notice: string, warning: string | null) => void;
}) {
  const label = showcaseEventLabel(kind);
  const original = (genreId: number): GenreDraft =>
    event?.genres.find((genre) => genre.genreId === genreId) ?? {
      skipped: false,
      choreographers: [],
    };
  const [date, setDate] = useState<string>(event?.performanceDate ?? "");
  /** 触ったジャンルだけ */
  const [drafts, setDrafts] = useState<Record<number, GenreDraft>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draftOf = (genreId: number) => drafts[genreId] ?? original(genreId);
  const change = (genreId: number, next: Partial<GenreDraft>) =>
    setDrafts((prev) => ({ ...prev, [genreId]: { ...draftOf(genreId), ...next } }));

  // 変えたところだけを送る。窓を開いているあいだに、ほかの3役が決めたぶんを戻さないため
  const changes = GENRES.flatMap(({ id }) => {
    const before = original(id);
    const after = draftOf(id);
    const beforeIds = before.choreographers.map((person) => person.userId);
    const afterIds = after.skipped ? [] : after.choreographers.map((person) => person.userId);
    const add = afterIds.filter((userId) => !beforeIds.includes(userId));
    const remove = beforeIds.filter((userId) => !afterIds.includes(userId));
    const skipChanged = before.skipped !== after.skipped;
    return skipChanged || add.length + remove.length > 0
      ? [{ genreId: id, ...(skipChanged ? { skipped: after.skipped } : {}), add, remove }]
      : [];
  });
  const dateReady = isValidDateString(date) && date >= todayInTokyo();
  const changed = changes.length > 0 || date !== (event?.performanceDate ?? "");

  async function send(method: "PUT" | "DELETE", body: unknown, notice: string) {
    setPending(true);
    setError(null);
    const res = await fetch("/api/admin/showcase-events", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const result = (await res?.json().catch(() => null)) as {
      events?: ShowcaseEvent[] | null;
      warning?: string;
      error?: string;
    } | null;
    setPending(false);
    if (!res?.ok) {
      setError(result?.error ?? "保存できませんでした。通信を確かめてもう一度お試しください。");
      return;
    }
    onSaved(result?.events ?? null, notice, result?.warning ?? null);
  }

  async function remove() {
    if (!event) return;
    const ok = await confirmAction({
      message: `${label}を削除しますか?\nコレオの指名も消えます。練習は、各ジャンルのふつうの練習として残ります。`,
      confirmLabel: "削除する",
      destructive: true,
    });
    if (ok) await send("DELETE", { id: event.id }, `${label}を削除しました`);
  }

  return (
    <Sheet
      title={`${label}のコレオ`}
      onClose={onClose}
      footer={
        <button
          type="button"
          disabled={pending || !dateReady || !changed}
          onClick={() =>
            send(
              "PUT",
              { id: event?.id ?? null, kind, performanceDate: date, genres: changes },
              `${label}のコレオを保存しました`,
            )
          }
          className={buttonClass}
        >
          {pending ? "保存中…" : "保存する"}
        </button>
      }
    >
      <div className="space-y-4">
        <Field label="本番の日">
          <input
            value={date}
            placeholder="20270310"
            inputMode="numeric"
            disabled={pending}
            onChange={(e) => setDate(normalizeDateInput(e.target.value))}
            onBlur={(e) => setDate(normalizeDateInput(e.target.value))}
            className={inputClass}
          />
        </Field>
        {isValidDateString(date) && !dateReady ? (
          <p className="text-[13px] text-[var(--danger-fg)]">今日からあとの日付にしてください。</p>
        ) : null}

        <ul className={groupClass} aria-label="ジャンル">
          {GENRES.map((genre) => {
            const draft = draftOf(genre.id);
            const expanded = open === genre.id;
            return (
              <li key={genre.id}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : genre.id)}
                  className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left active:bg-[var(--fill)]"
                >
                  <span className="w-24 shrink-0 text-[16px]">{genre.code}</span>
                  <span
                    className={`min-w-0 flex-1 truncate text-right text-[15px] ${
                      draft.choreographers.length > 0 && !draft.skipped ? "" : "text-[var(--muted)]"
                    }`}
                  >
                    {draft.skipped
                      ? "出ない"
                      : draft.choreographers.length > 0
                        ? draft.choreographers
                            .map((person) => splitMemberName(person.username).name)
                            .join("・")
                        : "未定"}
                  </span>
                  <span
                    aria-hidden
                    className={`text-[18px] text-[var(--muted)] transition-transform ${expanded ? "rotate-90" : ""}`}
                  >
                    ›
                  </span>
                </button>
                {expanded ? (
                  <div className="space-y-3 bg-[var(--background)] px-3 py-3">
                    <Segmented
                      label={`${genre.code}は出るか`}
                      value={draft.skipped ? "skip" : "join"}
                      options={[
                        { value: "join", label: "出る" },
                        { value: "skip", label: "出ない" },
                      ]}
                      onChange={(value) => change(genre.id, { skipped: value === "skip" })}
                    />
                    {draft.skipped ? null : (
                      <MemberPicker
                        people={people}
                        picked={draft.choreographers}
                        genreId={genre.id}
                        disabled={pending}
                        onChange={(choreographers) => change(genre.id, { choreographers })}
                      />
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-[var(--muted)]">
          コレオは、そのジャンルのショーケースの練習を本番の日まで足す・直す・消せます。
        </p>
        <ErrorMessage>{error}</ErrorMessage>
        {event ? (
          <button
            type="button"
            disabled={pending}
            onClick={remove}
            className={destructiveButtonClass}
          >
            この行事を削除する
          </button>
        ) : null}
      </div>
    </Sheet>
  );
}
