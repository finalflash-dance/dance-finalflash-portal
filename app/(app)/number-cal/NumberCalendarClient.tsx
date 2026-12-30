"use client";

import { useState } from "react";

import { NumberList, type NumberSummary } from "@/components/NumberList";
import {
  StudioPracticeSection,
  type StudioPractice,
} from "@/components/StudioPracticeSection";
import { Segmented } from "@/components/ui";
import { useCanWrite } from "@/lib/role";
import { GENRE_COLORS, type GenreCode } from "@/lib/constants";
import type { Showcase, ShowcasePerson, ShowcaseViewer } from "@/lib/showcases";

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
  viewer,
}: {
  currentUserId: string;
  numbers: NumberSummary[];
  numbersError: string | null;
  /**
   * スタ練を立てられるジャンル (1ジャン → 2ジャン → 3ジャン。v1.33) と、
   * それぞれの今日以降のスタ練。OB は空 (§3.6)。
   * 部門長・コレオとして関わっているほかのジャンルは、うしろに member: false で並ぶ (§3.10)
   */
  studioGenres: {
    id: number;
    code: string;
    practices: StudioPractice[];
    member?: boolean;
    showcases?: Showcase[] | null;
    leads?: ShowcasePerson[];
  }[];
  /** 対象期の候補 (現役に実在する期。新しい順) */
  generations: number[];
  viewer: ShowcaseViewer;
}) {
  const [section, setSection] = useState<"numbers" | "studio">("numbers");
  const [genreFilter, setGenreFilter] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const canWrite = useCanWrite();

  const hasStudio = studioGenres.length > 0;
  const studioCount = studioGenres.reduce((sum, g) => sum + g.practices.length, 0);
  const shownGenres =
    genreFilter === null
      ? studioGenres
      : studioGenres.filter((g) => g.id === genreFilter);

  return (
    <div className="space-y-4">
      {/* 大きな見出しと右上の + (Figma C1 / v1.66) */}
      <div className="flex items-end justify-between gap-3 pt-1">
        <h1 className="text-[34px] font-bold leading-tight">ナンバー</h1>
        {canWrite && (!hasStudio || section === "numbers") ? (
          <button
            type="button"
            aria-label="ナンバーを作る"
            onClick={() => setCreating(true)}
            className="glass glass-press grid h-11 w-11 place-items-center rounded-full"
            data-tour="number-create"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        ) : null}
      </div>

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
          creating={creating}
          onCreatingChange={setCreating}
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
              member={genre.member}
              showcases={genre.showcases}
              leads={genre.leads}
              viewer={viewer}
              // ツアーの吹き出しは最初の欄にだけ付ける
              tour={index === 0}
            />
          ))}
        </div>
      )}
    </div>
  );
}
