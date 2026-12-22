import type { AvailabilityLookup } from "@/lib/scheduling/availability";
import type { SlotInfo } from "@/lib/slots";

/** 来られる人がこれより少ないコマは赤。割り振りと公開の画面で同じ基準を使う (v1.80) */
export const FEW_PEOPLE = 5;

/** 来られる人の数 (ジャンルのコマだけ)。回答が無ければ null */
export function slotPeople(
  availability: AvailabilityLookup | null,
  date: string,
  slot: SlotInfo,
): number | null {
  if (!availability || slot.status !== "genre" || slot.genreId === null) return null;
  return availability(date, slot.startTime, slot.endTime, slot.genreId)?.ok ?? null;
}
