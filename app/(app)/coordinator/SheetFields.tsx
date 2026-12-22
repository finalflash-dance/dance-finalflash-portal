"use client";

import { useRoomSections } from "@/lib/rooms";

/** 予約表の登録で使う入力 (SPEC.md §6.11)。CSV と一緒に入れる欄と、あとから足す欄で共用する */

export const datePillClass =
  "rounded-[8px] bg-[var(--fill)] px-2.5 py-1.5 text-[16px] tabular-nums outline-none";

/** 写っている所在。複数選べる */
export function SectionChips({
  picked,
  disabled,
  onChange,
}: {
  picked: readonly string[];
  disabled?: boolean;
  onChange: (next: string[]) => void;
}) {
  // 部屋の並びが離れていると同じ所在が2回出てくるので、1つにまとめる
  const sections = [...new Set(useRoomSections().map((group) => group.section))];
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {sections.map((section) => {
        const on = picked.includes(section);
        return (
          <label
            key={section}
            className={`flex cursor-pointer items-center rounded-full px-3 py-1.5 text-[14px] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--tint)] ${
              on ? "bg-[var(--tint-solid)] text-white" : "bg-[var(--fill)]"
            }`}
          >
            <input
              type="checkbox"
              className="sr-only"
              checked={on}
              disabled={disabled}
              onChange={() =>
                onChange(on ? picked.filter((s) => s !== section) : [...picked, section])
              }
            />
            {section}
          </label>
        );
      })}
    </div>
  );
}
