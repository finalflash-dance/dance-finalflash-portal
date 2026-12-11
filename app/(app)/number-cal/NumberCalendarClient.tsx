"use client";

import { useState } from "react";

import { NumberList, type NumberSummary } from "@/components/NumberList";
import {
  StudioPracticeSection,
  type StudioPractice,
} from "@/components/StudioPracticeSection";
import { Segmented } from "@/components/ui";
import { GENRE_COLORS, type GenreCode } from "@/lib/constants";

/**
 * タブ② ナンバー / ジャンル練 (SPEC.md §6.3 / §6.3.1 / §6.7.12 / v1.56)
 *
 * 上部の切り替えで「ナンバー」と「ジャンル練(スタ練)」を分ける (OB はナンバーだけ)。
 * カレンダーはマイカレンダーへ一本化しており、ここは予定とメンバーを作る画面。
 */
export function NumberCalendarClient({
  currentUserId,
  numbers,
  numbersError,
  studioGenres,
  generations,
  isAdmin = false,
}: {
  currentUserId: string;
  numbers: NumberSummary[];
  numbersError: string | null;
  /**
   * スタ練を立てられるジャンル (1ジャン → 2ジャン → 3ジャン。v1.33) と、
   * それぞれの今日以降のスタ練。OB は空 (§3.6)
   */
  studioGenres: { id: number; code: string; practices: StudioPractice[] }[];
  /** 対象期の候補 (現役に実在する期。新しい順) */
  generations: number[];
  isAdmin?: boolean;
}) {
  const [section, setSection] = useState<"numbers" | "studio">("numbers");
  const [genreFilter, setGenreFilter] = useState<number | null>(null);

  const hasStudio = studioGenres.length > 0;
  const studioCount = studioGenres.reduce((sum, g) => sum + g.practices.length, 0);
  const shownGenres =
    genreFilter === null
      ? studioGenres
      : studioGenres.filter((g) => g.id === genreFilter);

  return (
    <div className="space-y-4">
      {hasStudio ? (
        <Segmented
          label="表示する種別"
          size="large"
          value={section}
          options={[
            { value: "numbers", label: `ナンバー(${numbers.length})` },
            { value: "studio", label: `ジャンル練(${studioCount})` },
          ]}
          onChange={setSection}
        />
      ) : null}

      {!hasStudio || section === "numbers" ? (
        <NumberList
          numbers={numbers}
          currentUserId={currentUserId}
          loadError={numbersError}
          isAdmin={isAdmin}
        />
      ) : (
        <div className="space-y-4">
          {studioGenres.length > 1 ? (
            <div className="flex flex-wrap gap-1.5" aria-label="ジャンルで絞り込む">
              <button
                type="button"
                aria-pressed={genreFilter === null}
                onClick={() => setGenreFilter(null)}
                className={`h-9 rounded-full px-3 text-[13px] font-semibold ${
                  genreFilter === null
                    ? "bg-[var(--tint-solid)] text-white"
                    : "bg-[var(--cell)] text-[var(--foreground)]"
                }`}
              >
                すべて({studioCount})
              </button>
              {studioGenres.map((g) => {
                const on = genreFilter === g.id;
                const color = GENRE_COLORS[g.code as GenreCode];
                return (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setGenreFilter(g.id)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold ${
                      on
                        ? "bg-[var(--tint-solid)] text-white"
                        : "bg-[var(--cell)] text-[var(--foreground)]"
                    }`}
                  >
                    <span
                      aria-hidden
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: on ? "#fff" : color?.bg }}
                    />
                    {g.code}({g.practices.length})
                  </button>
                );
              })}
            </div>
          ) : null}

          {shownGenres.map((genre, index) => (
            <StudioPracticeSection
              key={genre.id}
              genreCode={genre.code}
              genreId={genre.id}
              practices={genre.practices}
              generations={generations}
              currentUserId={currentUserId}
              // ツアーの吹き出しは最初の欄にだけ付ける
              tour={index === 0}
            />
          ))}
        </div>
      )}
    </div>
  );
}
