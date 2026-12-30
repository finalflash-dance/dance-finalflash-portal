"use client";

import { CenterDialog } from "@/components/CenterDialog";
import { fillButtonClass, primaryButtonClass } from "@/components/ui";
import { GENRE_BY_ID, GENRE_COLORS } from "@/lib/constants";
import { showcaseEventLabel, type ChoreoReminder } from "@/lib/showcase-events";

/**
 * コレオの再設定の窓 (SPEC.md §6.7.9 / v1.97)。3役だけに出す
 *
 * 「あとで」は来週まで出さない。外側を押して閉じたときは、次の起動でまた出す。
 */
export function ChoreoReminderDialog({
  reminder,
  onDecide,
  onLater,
  onClose,
}: {
  reminder: ChoreoReminder;
  onDecide: () => void;
  onLater: () => void;
  onClose: () => void;
}) {
  return (
    <CenterDialog labelledBy="choreo-reminder-title" onClose={onClose}>
      <h2 id="choreo-reminder-title" className="text-center text-[20px] font-bold">
        {showcaseEventLabel(reminder.kind)}のコレオを決めましょう
      </h2>
      <p className="mt-4 text-center text-[13px] text-[var(--muted)]">
        まだ決まっていないジャンル
      </p>
      <ul className="mt-2 flex flex-wrap justify-center gap-1.5">
        {reminder.genreIds.map((id) => {
          const code = GENRE_BY_ID.get(id)?.code;
          return code ? (
            <li
              key={id}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--cell)] px-3 text-[14px] font-semibold"
            >
              <span
                aria-hidden
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: GENRE_COLORS[code].bg }}
              />
              {code}
            </li>
          ) : null;
        })}
      </ul>
      <div className="mt-5 space-y-2">
        <button type="button" onClick={onDecide} className={primaryButtonClass}>
          コレオを決める
        </button>
        <button type="button" onClick={onLater} className={fillButtonClass}>
          あとで
        </button>
      </div>
    </CenterDialog>
  );
}
