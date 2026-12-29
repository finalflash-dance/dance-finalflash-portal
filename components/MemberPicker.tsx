"use client";

import { useState } from "react";

import { inputClass } from "@/components/ui";
import { memberCodeLabel, splitMemberName } from "@/lib/member-name";
import type { ShowcasePerson } from "@/lib/showcases";

export interface PickerPerson extends ShowcasePerson {
  mainGenreId: number;
}

/**
 * 名簿から人を選ぶ欄 (部門長・コレオ。SPEC.md §3.10 / v1.97)
 *
 * 選んだ人は上に並び、押すと外れる。検索が空のときは `genreId` を1ジャンに持つ人だけを出し、
 * 打つと全員から探す (コレオはほかのジャンルの人のこともある)。
 */
export function MemberPicker({
  people,
  picked,
  genreId,
  disabled = false,
  onChange,
}: {
  /** 選べる人 (現役)。null = 読み込み中 */
  people: PickerPerson[] | null;
  picked: ShowcasePerson[];
  genreId: number;
  disabled?: boolean;
  onChange: (next: ShowcasePerson[]) => void;
}) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (people ?? []).filter((person) =>
    words.length === 0
      ? person.mainGenreId === genreId
      : words.every((word) => person.username.toLowerCase().includes(word)),
  );
  const pickedIds = new Set(picked.map((person) => person.userId));

  function toggle(person: ShowcasePerson) {
    onChange(
      pickedIds.has(person.userId)
        ? picked.filter((p) => p.userId !== person.userId)
        : [...picked, { userId: person.userId, username: person.username }],
    );
  }

  return (
    <div className="space-y-2">
      {picked.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {picked.map((person) => (
            <li key={person.userId}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => toggle(person)}
                aria-label={`${person.username} を外す`}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--tint-soft)] pl-3 pr-2.5 text-[14px] font-semibold text-[var(--tint)] disabled:opacity-50"
              >
                {person.username}
                <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <input
        type="search"
        aria-label="名前・期・ジャンルで探す"
        value={query}
        placeholder="全員から探す(例: 24POP)"
        disabled={disabled}
        onChange={(e) => setQuery(e.target.value)}
        className={inputClass}
      />

      {people === null ? (
        <p className="text-[15px] text-[var(--muted)]">名簿を読み込み中…</p>
      ) : shown.length === 0 ? (
        <p className="rounded-xl bg-[var(--cell)] px-4 py-4 text-center text-[15px] text-[var(--muted)]">
          該当する人がいません
        </p>
      ) : (
        <ul className="max-h-60 overflow-y-auto rounded-xl bg-[var(--cell)]">
          {shown.map((person, index) => {
            const on = pickedIds.has(person.userId);
            const member = splitMemberName(person.username);
            return (
              <li key={person.userId}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  disabled={disabled}
                  onClick={() => toggle(person)}
                  className="flex min-h-12 w-full items-center px-4 text-left active:bg-[var(--fill)] disabled:opacity-50"
                >
                  <span
                    className={`flex min-w-0 flex-1 items-center gap-3 self-stretch py-2 ${
                      index > 0 ? "border-t border-[var(--separator)]" : ""
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px]">{member.name}</span>
                      <span className="block truncate text-[13px] text-[var(--muted)]">
                        {memberCodeLabel(member)}
                      </span>
                    </span>
                    <span
                      aria-hidden
                      className={`grid h-6 w-6 shrink-0 place-items-center rounded-full transition-colors ${
                        on ? "bg-[var(--tint-solid)] text-white" : "border-2 border-[var(--separator)]"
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
    </div>
  );
}
