"use client";

import { CenterDialog } from "@/components/CenterDialog";
import { fillButtonClass, primaryButtonClass } from "@/components/ui";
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
      <p className="mt-2 text-center text-[15px] text-[var(--muted)]">
        あと{reminder.genreIds.length}ジャンル
      </p>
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
