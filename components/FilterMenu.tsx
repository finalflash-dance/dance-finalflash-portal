"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * 絞り込みのプルダウン (SPEC.md §12 / v1.65)。
 * 横に並ぶチップの代わりに、1つのボタンから条件の一覧を開く。
 * 項目は区切りごとに1つだけ選べる(押すとすぐ効く。閉じるのは外を押すか Esc)
 */
export interface FilterSection {
  label: string;
  options: { key: string; label: string; on: boolean; onSelect: () => void }[];
}

export function FilterMenu({
  summary,
  sections,
  label = "絞り込み",
  title,
  align = "right",
}: {
  summary: string;
  sections: FilterSection[];
  label?: string;
  /** ボタンの頭に太字で出す名前(「期」など)。あるときは線の絵を出さない */
  title?: string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${label}: ${summary}`}
        onClick={() => setOpen((v) => !v)}
        className="glass glass-press flex h-10 max-w-[12rem] items-center gap-1.5 rounded-full px-3.5 text-[15px] font-semibold"
      >
        {title ? (
          <span aria-hidden>{title}</span>
        ) : (
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M7 12h10M10 18h4" />
          </svg>
        )}
        <span className={`truncate ${title ? "font-normal text-[var(--muted)]" : ""}`}>{summary}</span>
        <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--muted)]">
          <path d="M8 9l4-4 4 4M8 15l4 4 4-4" />
        </svg>
      </button>
      {open ? (
        <>
          <button
            type="button"
            aria-label="閉じる"
            tabIndex={-1}
            className="fixed inset-0 z-30 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div
            id={panelId}
            role="group"
            aria-label={label}
            className={`dialog-pop dialog-float absolute top-full z-40 mt-2 max-h-[62dvh] w-64 overflow-y-auto rounded-2xl py-1.5 ${
              align === "right" ? "right-0 origin-top-right" : "left-0 origin-top-left"
            }`}
          >
            {sections.map((section, index) => (
              <div key={section.label} className={index > 0 ? "border-t border-[var(--separator)] pt-1.5 mt-1.5" : ""}>
                <p className="px-4 pb-0.5 pt-1 text-[12px] font-semibold text-[var(--muted)]">{section.label}</p>
                <ul>
                  {section.options.map((option) => (
                    <li key={option.key}>
                      <button
                        type="button"
                        aria-pressed={option.on}
                        onClick={option.onSelect}
                        className="flex min-h-11 w-full items-center gap-2 px-4 text-left text-[16px] active:bg-[var(--fill)]"
                      >
                        <span className="w-4 shrink-0 text-[var(--tint)]" aria-hidden>
                          {option.on ? (
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M5 12.5l4.5 4.5L19 7.5" />
                            </svg>
                          ) : null}
                        </span>
                        <span className={option.on ? "font-semibold" : ""}>{option.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
