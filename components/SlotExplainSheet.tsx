"use client";

import { Sheet } from "@/components/Sheet";
import { GENRE_COLORS, type GenreCode } from "@/lib/constants";
import type { SlotExplanation } from "@/lib/scheduling/explain";
import { formatDateLabel } from "@/lib/time";
import { showToast } from "@/lib/toast";
import type { DateString } from "@/lib/types";

/**
 * 割り振り案の「なぜこのジャンルか」比較シート (SPEC.md §6.8.4 / v1.54)
 *
 * 結果のコマ割り表からどのコマ(空き含む)を押しても開き、
 * 全ジャンルの見込み人数・重なり減点・制約理由・コピー用の説明文を表示する。
 */
export function SlotExplainSheet({
  explanation,
  onClose,
}: {
  explanation: SlotExplanation;
  onClose: () => void;
}) {
  const maxScore = Math.max(
    1,
    ...explanation.genres.map((g) => g.weightedScore),
  );
  const assignedColor = explanation.assignedGenreCode
    ? GENRE_COLORS[explanation.assignedGenreCode as GenreCode]
    : null;
  const title = `${formatDateLabel(explanation.date as DateString)} ${explanation.startTime}〜${explanation.endTime}`;

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(explanation.summary);
      showToast("説明をコピーしました");
    } catch {
      showToast("コピーできませんでした");
    }
  }

  return (
    <Sheet title={title} onClose={onClose} wide>
      <div className="space-y-4">
        <section
          aria-label="割り当ての理由"
          className="space-y-2.5 rounded-2xl bg-[var(--cell)] p-3.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-semibold">{explanation.roomName}</span>
            {explanation.isBigRoom ? (
              <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[12px] font-medium text-[var(--muted)]">
                広い部屋 ×{Number(explanation.roomWeight.toFixed(2))}
              </span>
            ) : explanation.roomWeight < 1 ? (
              <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[12px] font-medium text-[var(--muted)]">
                狭い部屋 ×{Number(explanation.roomWeight.toFixed(2))}
              </span>
            ) : null}
            {explanation.assignedGenreCode && assignedColor ? (
              <span
                className="ml-auto rounded-full px-2.5 py-0.5 text-[13px] font-bold"
                style={{ backgroundColor: assignedColor.bg, color: assignedColor.fg }}
              >
                {explanation.assignedGenreCode}
              </span>
            ) : (
              <span className="ml-auto rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-[13px] font-semibold text-[var(--muted)]">
                空き
              </span>
            )}
          </div>
          <p className="text-[14px] leading-relaxed">{explanation.summary}</p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void copySummary()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-[13px] font-semibold text-[var(--tint)] active:opacity-70"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <rect x="9" y="9" width="13" height="13" rx="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              説明をコピー
            </button>
          </div>
        </section>

        <section aria-labelledby="slot-compare-heading" className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 id="slot-compare-heading" className="text-[15px] font-semibold">
              全ジャンルの比較
            </h3>
            <span className="text-[12px] text-[var(--muted)] tabular-nums">
              目標 {explanation.perGenreTarget}〜{explanation.perGenreTarget + 1}コマ
            </span>
          </div>
          <ul className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--cell)]">
            {explanation.genres.map((row) => {
              const color = GENRE_COLORS[row.code as GenreCode];
              const blocked = row.blockers.length > 0;
              const ratio = Math.min(100, (row.weightedScore / maxScore) * 100);
              return (
                <li
                  key={row.genreId}
                  className={`space-y-1.5 px-3.5 py-2.5 ${
                    row.isAssigned
                      ? "bg-[var(--background)]"
                      : blocked
                        ? "opacity-65"
                        : ""
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-flex min-w-[68px] items-center justify-center rounded-md px-2 py-0.5 text-[12px] font-bold"
                      style={{ backgroundColor: color?.bg, color: color?.fg }}
                    >
                      {row.code}
                    </span>
                    {row.isAssigned ? (
                      <span className="rounded-full bg-[var(--tint-solid)] px-2 py-0.5 text-[11px] font-bold text-white">
                        割当
                      </span>
                    ) : null}
                    <span className="text-[13px] tabular-nums">
                      ○{row.ok} △{row.maybe}
                      <span className="ml-1.5 text-[12px] text-[var(--muted)]">
                        (1ジャン○{row.mainOk}/{row.mainMembers})
                      </span>
                    </span>
                    <span className="ml-auto text-[14px] font-bold tabular-nums">
                      {row.weightedScore.toFixed(1)}点
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--fill)]">
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${ratio}%`,
                          backgroundColor: blocked
                            ? "var(--muted)"
                            : color?.bg ?? "var(--tint-solid)",
                        }}
                      />
                    </span>
                    <span className="shrink-0 text-[11px] text-[var(--muted)] tabular-nums">
                      月{row.monthSlots}コマ・広{row.bigSlots}
                    </span>
                  </div>

                  {row.positives.length > 0 || row.penalties.length > 0 || row.blockers.length > 0 ? (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {row.positives.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[var(--status-present-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-present-fg)]"
                        >
                          {tag}
                        </span>
                      ))}
                      {row.penalties.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[var(--status-partial-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-partial-fg)]"
                        >
                          {tag}
                        </span>
                      ))}
                      {row.blockers.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[var(--status-absent-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-absent-fg)]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </Sheet>
  );
}
