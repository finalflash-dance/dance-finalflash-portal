"use client";

import { useEffect, useId } from "react";

/**
 * 画面の中央に浮かぶ小さな窓 (SPEC.md §12 / v1.81)
 *
 * イベントの詳細と空きコマの窓に使う。下から出る窓 (Sheet) は画面の下に貼り付き、
 * 下の端が切れて見えた (Haru「下からホバーする感じは維持しつつ、下に見切れてる感じを無くそう」)。
 * 中央に置き、下から少し浮き上がって出る。閉じるのは**窓の外側を押す**か Esc だけで、
 * × や「閉じる」のボタンは置かない (施設の予約表の窓 v1.71.1 と同じ)。
 */
export function CenterCard({
  title,
  label,
  onClose,
  children,
}: {
  /** 見出し。無いときは label を読み上げに使う */
  title?: React.ReactNode;
  /** 読み上げ用の窓の名前 */
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const titleId = useId();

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
      className="backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-[max(env(safe-area-inset-top),16px)]"
    >
      <button
        type="button"
        aria-label="閉じる"
        tabIndex={-1}
        className="absolute inset-0 h-full w-full cursor-default"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title ? undefined : label}
        aria-labelledby={title ? titleId : undefined}
        className="float-up dialog-float relative z-10 max-h-[80dvh] w-full max-w-sm overflow-y-auto rounded-[26px] p-5"
      >
        {title ? (
          <h2 id={titleId} className="text-[20px] font-bold leading-tight">
            {title}
          </h2>
        ) : null}
        {children}
      </div>
    </div>
  );
}

/** 中央の窓の中で、小さく同じ大きさで横に並べるボタン (申請の用途など) */
export const centerCardChoiceClass =
  "rounded-full bg-[var(--fill)] px-3 py-2.5 text-center text-[14px] font-semibold text-[var(--tint)] active:opacity-70 disabled:opacity-40";
