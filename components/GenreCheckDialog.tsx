"use client";

import { useEffect } from "react";

import { fillButtonClass, groupClass, primaryButtonClass } from "@/components/ui";
import { GENRE_BY_ID, GENRE_COLORS } from "@/lib/constants";

/**
 * 締切のあとのジャンルの確認の窓 (SPEC.md §6.7.9)
 *
 * 画面の中央に出し、いまのジャンルを見せて「変えるか・このままか」を聞く。
 * 外側を押すか Esc で閉じたときは答えていないので、次の起動でまた出す。
 */
export function GenreCheckDialog({
  deadlineTitle,
  genreIds,
  onChange,
  onKeep,
  onClose,
}: {
  deadlineTitle: string;
  /** 1ジャン・2ジャン・3ジャンの順。設定していなければ null */
  genreIds: readonly [number, number | null, number | null];
  onChange: () => void;
  onKeep: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      data-no-swipe
      className="backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-5"
    >
      <button
        type="button"
        aria-label="閉じる"
        tabIndex={-1}
        data-no-press
        className="absolute inset-0 h-full w-full cursor-default"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="genre-check-title"
        className="dialog-pop relative z-10 max-h-[86dvh] w-full max-w-sm overflow-y-auto rounded-[28px] bg-[var(--background)] p-5"
      >
        <p className="truncate text-center text-[13px] text-[var(--muted)]">
          「{deadlineTitle}」の締切が過ぎました
        </p>
        <h2 id="genre-check-title" className="mt-1 text-center text-[20px] font-bold">
          ジャンルは変わりましたか?
        </h2>

        <dl className={`${groupClass} mt-4`}>
          {genreIds.map((id, index) => {
            const code = id === null ? null : (GENRE_BY_ID.get(id)?.code ?? null);
            return (
              <div key={index} className="flex items-center gap-3 px-4 py-3">
                <dt className="flex-1 text-[15px] text-[var(--muted)]">{index + 1}ジャン</dt>
                <dd className="flex items-center gap-2 text-[17px] font-semibold">
                  {code ? (
                    <>
                      <span
                        aria-hidden
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ background: GENRE_COLORS[code].bg }}
                      />
                      {code}
                    </>
                  ) : (
                    <span className="font-normal text-[var(--muted)]">なし</span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>

        <div className="mt-5 space-y-2">
          <button type="button" onClick={onChange} className={primaryButtonClass}>
            ジャンルを変更する
          </button>
          <button type="button" onClick={onKeep} className={fillButtonClass}>
            このままでよい
          </button>
        </div>
        <p className="mt-3 text-center text-[13px] text-[var(--muted)]">
          2ジャンと3ジャンは、設定からいつでも変更できます。
        </p>
      </div>
    </div>
  );
}
