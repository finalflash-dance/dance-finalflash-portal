"use client";

import { mediumButtonClass } from "@/components/ui";

/** ファイルを選ぶボタン (v1.85)。ブラウザの「ファイル未選択」の欄を出さない */
export function FilePick({
  label,
  accept,
  disabled = false,
  onPick,
}: {
  label: string;
  accept: string;
  disabled?: boolean;
  onPick: (files: File[]) => void;
}) {
  return (
    <label
      className={`${mediumButtonClass} relative w-fit cursor-pointer focus-within:ring-2 focus-within:ring-[var(--tint)] ${disabled ? "opacity-40" : ""}`}
    >
      {label}
      <input
        type="file"
        accept={accept}
        multiple
        disabled={disabled}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          // 同じファイルを選び直しても change が発火するようにする
          e.target.value = "";
          if (files.length > 0) onPick(files);
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </label>
  );
}
