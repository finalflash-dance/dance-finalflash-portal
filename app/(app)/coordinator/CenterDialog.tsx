"use client";

import { useEffect, useId } from "react";

/**
 * 画面の中央に出す窓 (SPEC.md §12 / v1.65・v1.80)。外側を押すか Esc で閉じる。
 * 折衝の画面の窓は全部これにそろえる
 */
export function CenterDialog({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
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
    <div data-no-swipe className="backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4">
      <button type="button" aria-label="閉じる" className="absolute inset-0 h-full w-full cursor-default" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="dialog-pop dialog-float relative z-10 max-h-[84dvh] w-full max-w-md overflow-y-auto rounded-[26px] p-5"
      >
        <h2 id={titleId} className="text-[20px] font-bold leading-tight tabular-nums">
          {title}
        </h2>
        {subtitle ? <p className="mt-0.5 text-[14px] text-[var(--muted)]">{subtitle}</p> : null}
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
