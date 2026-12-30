"use client";

import { useEffect } from "react";

/** 画面の中央に出す窓の枠 (SPEC.md §6.7.9)。外側を押すか Esc で閉じる */
export function CenterDialog({
  labelledBy,
  onClose,
  children,
}: {
  /** 見出しの id */
  labelledBy: string;
  onClose: () => void;
  children: React.ReactNode;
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
        aria-labelledby={labelledBy}
        className="dialog-pop relative z-10 max-h-[86dvh] w-full max-w-sm overflow-y-auto rounded-[28px] bg-[var(--background)] p-5"
      >
        {children}
      </div>
    </div>
  );
}
