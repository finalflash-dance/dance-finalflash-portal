import { TIMEZONE } from "@/lib/time";

const DATE_FORMAT = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE });

export function keyDate(at: string): string {
  return DATE_FORMAT.format(new Date(at));
}

export function keyDuration(start: string, end: string | number): string {
  const elapsed = (typeof end === "number" ? end : Date.parse(end)) - Date.parse(start);
  const minutes = Math.max(0, Math.floor(elapsed / 60_000));
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor(minutes / 60) % 24;
  const rest = minutes % 60;
  if (days) return `${days}日${hours ? `${hours}時間` : ""}`;
  if (hours) return `${hours}時間${rest ? `${rest}分` : ""}`;
  return `${rest}分`;
}
