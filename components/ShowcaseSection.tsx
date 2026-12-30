import Link from "next/link";

import { groupClass, smallButtonClass } from "@/components/ui";
import { splitMemberName } from "@/lib/member-name";
import { CHOREO_SETTINGS_PATH } from "@/lib/showcase-events";
import type { Showcase, ShowcasePerson, ShowcaseViewer } from "@/lib/showcases";
import { formatDateLabel } from "@/lib/time";

const names = (people: readonly ShowcasePerson[]) =>
  people.map((person) => splitMemberName(person.username).name).join("・");

/** ジャンルのショーケースと、部門長・コレオ (SPEC.md §3.10 / v1.97)。決めるのは3役だけ */
export function ShowcaseSection({
  showcases,
  leads,
  viewer,
}: {
  /** このジャンルの、本番がまだの枠 */
  showcases: Showcase[];
  /** このジャンルの部門長 */
  leads: ShowcasePerson[];
  viewer: ShowcaseViewer;
}) {
  const canAssign = viewer.role === "admin";
  if (showcases.length === 0 && !canAssign && leads.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-[14px] text-[var(--muted)]">
          ショーケース
          {leads.length > 0 ? <span className="ml-2">部門長: {names(leads)}</span> : null}
        </h3>
        {canAssign ? (
          <Link href={CHOREO_SETTINGS_PATH} className={`${smallButtonClass} shrink-0`}>
            コレオを決める
          </Link>
        ) : null}
      </div>

      {showcases.length > 0 ? (
        <ul className={groupClass}>
          {showcases.map((showcase) => (
            <li key={showcase.id} className="px-3 py-2">
              <span className="block truncate text-[16px] font-semibold leading-[22px]">
                {showcase.name}
              </span>
              <span className="block text-[14px] leading-[20px] text-[var(--muted)]">
                本番 {formatDateLabel(showcase.performanceDate)}・コレオ{" "}
                {showcase.choreographers.length > 0 ? names(showcase.choreographers) : "未定"}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
