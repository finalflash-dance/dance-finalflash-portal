import { TIMEZONE } from "@/lib/time";

const DATE_FORMAT = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE });

export function keyDate(at: string): string {
  return DATE_FORMAT.format(new Date(at));
}
