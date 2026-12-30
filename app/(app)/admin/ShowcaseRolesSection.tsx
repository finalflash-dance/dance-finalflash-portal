"use client";

import { useEffect, useRef, useState } from "react";

import { groupClass } from "@/components/ui";
import { GENRES } from "@/lib/constants";
import {
  showcaseEventLabel,
  undecidedGenreIds,
  upcomingShowcaseEvents,
  type ShowcaseEvent,
} from "@/lib/showcase-events";
import type { GenreLead } from "@/lib/showcases";
import { todayInTokyo } from "@/lib/time";

import type { AdminUser } from "./AdminClient";
import { GenreLeadsSection } from "./GenreLeadsSection";
import { ShowcaseEventsSection } from "./ShowcaseEventsSection";

/**
 * 部門長とコレオ (SPEC.md §6.5 / v1.97)
 *
 * 使うのは代替わりと行事のたびだけなので、ふだんは1行に畳んで名簿の場所を空ける。
 * リマインドと「コレオを決める」から来たときは、開いてコレオの欄まで送る。
 */
export function ShowcaseRolesSection({
  initialLeads,
  initialEvents,
  users,
}: {
  /** null = 0045 の表が無い DB で、その欄を出さない */
  initialLeads: GenreLead[] | null;
  initialEvents: ShowcaseEvent[] | null;
  users: AdminUser[];
}) {
  // 畳んでも、保存した内容を忘れないようにここで持つ
  const [leads, setLeads] = useState(initialLeads);
  const [events, setEvents] = useState(initialEvents);
  const [open, setOpen] = useState(false);
  const [linked, setLinked] = useState(false);
  const choreographers = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const follow = () => {
      if (window.location.hash !== "#choreographers") return;
      setOpen(true);
      setLinked(true);
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  useEffect(() => {
    if (!open || !linked) return;
    choreographers.current?.scrollIntoView({ block: "center" });
    setLinked(false);
  }, [open, linked]);

  if (!leads && !events) return null;
  const next = events ? upcomingShowcaseEvents(events, todayInTokyo())[0] : null;

  return (
    <section className="space-y-4">
      <div className={groupClass}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left active:bg-[var(--fill)]"
        >
          <span className="shrink-0 text-[17px] font-semibold">部門長とコレオ</span>
          <span className="min-w-0 flex-1 truncate text-right text-[15px] text-[var(--muted)]">
            {next
              ? `${showcaseEventLabel(next.kind)} ${
                  next.event
                    ? `${GENRES.length - undecidedGenreIds(next.event).length}/${GENRES.length} 決定`
                    : "未定"
                }`
              : null}
          </span>
          <span
            aria-hidden
            className={`text-[18px] text-[var(--muted)] transition-transform ${open ? "rotate-90" : ""}`}
          >
            ›
          </span>
        </button>
      </div>
      {open && leads ? (
        <GenreLeadsSection leads={leads} onChange={setLeads} users={users} />
      ) : null}
      {open && events ? (
        <div ref={choreographers}>
          <ShowcaseEventsSection events={events} onChange={setEvents} users={users} />
        </div>
      ) : null}
    </section>
  );
}
