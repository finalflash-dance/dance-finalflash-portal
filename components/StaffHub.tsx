import Link from "next/link";

import { GroupHeader } from "@/components/ui";

/**
 * 運営のまとめ (SPEC.md §7 / v1.67。Figma「UI案 v4」D1)
 *
 * 折衝・イベント・管理者の画面を、ここ1枚から開く。以前は運営の画面の上に
 * 切り替え (StaffNav) を並べていた。折衝はいまの回の進み具合をカードで見せる。
 */
export interface StaffHubRound {
  /** 対象の月 (1〜12) */
  month: number;
  /** いまの段階の言葉 (例:「希望を集めています」) */
  stage: string;
  /** 4つの手順のうち済んだ数 */
  done: number;
}

export function StaffHub({
  round,
  isAdmin,
  showCoordinator = true,
  showEvents,
  memberCount,
  inviteLabel,
  activeNumberCount = null,
}: {
  round: StaffHubRound | null;
  isAdmin: boolean;
  /** 折衝の画面を使えるか。オーガナイザーだけの人には出さない (§3.9) */
  showCoordinator?: boolean;
  showEvents: boolean;
  /** 3役だけ。メンバーの人数 */
  memberCount: number | null;
  /** 3役だけ。招待の受付の状態 (受付中・停止中) */
  inviteLabel: string | null;
  /** 3役だけ。進行中のナンバーの数 (v1.68) */
  activeNumberCount?: number | null;
}) {
  const plans: Row[] = [];
  if (showEvents) plans.push({ href: "/manage", label: "イベント・締切", icon: <CalendarIcon /> });
  if (showEvents && isAdmin) {
    plans.push({ href: "/manage#announcements", label: "全体へのお知らせ", icon: <MegaphoneIcon /> });
  }
  if (isAdmin) {
    plans.push({
      href: "/staff/numbers",
      label: "進行中のナンバー",
      icon: <NumbersIcon />,
      value: activeNumberCount === null ? undefined : String(activeNumberCount),
    });
  }
  const people: Row[] = isAdmin
    ? [
        {
          href: "/admin",
          label: "メンバー",
          icon: <PeopleIcon />,
          value: memberCount === null ? undefined : String(memberCount),
        },
        { href: "/invites", label: "新メンバーの招待", icon: <InviteIcon />, value: inviteLabel ?? undefined },
        { href: "/admin#recover", label: "パスキーの再登録", icon: <RecoverIcon /> },
      ]
    : [];

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 pb-8 pt-2">
      <h1 className="text-[34px] font-bold leading-tight">運営</h1>

      {showCoordinator ? (
        <Link
          href="/coordinator"
          prefetch
          className="block rounded-[20px] bg-[var(--cell)] px-4 pb-3.5 pt-3.5 active:opacity-70"
        >
          <span className="flex items-center gap-3">
            <IconTile>
              <ShuffleIcon />
            </IconTile>
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-bold leading-snug">折衝</span>
              <span className="block truncate text-[15px] text-[var(--muted)]">
                {round ? `${round.month}月 ・ ${round.stage}` : "受付中の回はありません"}
              </span>
            </span>
            <Chevron />
          </span>
          <span className="mt-3 grid grid-cols-4 gap-1" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className={`h-1 rounded-full ${
                  round && i < Math.max(round.done, 1) ? "bg-[var(--tint-solid)]" : "bg-[var(--fill)]"
                }`}
              />
            ))}
          </span>
          {round ? <span className="sr-only">4つの手順のうち{round.done}つ済み</span> : null}
        </Link>
      ) : null}

      {plans.length ? <Group title="予定" rows={plans} /> : null}
      {people.length ? <Group title="人" rows={people} /> : null}
      <Group
        title="記録"
        rows={[{ href: "/history", label: "練習場所の使用記録", icon: <BuildingIcon /> }]}
      />
    </main>
  );
}

interface Row {
  href: string;
  label: string;
  icon: React.ReactNode;
  value?: string;
}

function Group({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section>
      <GroupHeader>{title}</GroupHeader>
      <ul className="overflow-hidden rounded-[20px] bg-[var(--cell)]">
        {rows.map((row, index) => (
          <li key={row.href}>
            <Link href={row.href} prefetch className="flex items-center gap-3 pl-4 active:bg-[var(--fill)]">
              <IconTile>{row.icon}</IconTile>
              <span
                className={`flex min-h-[52px] min-w-0 flex-1 items-center gap-2 pr-4 ${
                  index > 0 ? "border-t border-[var(--separator)]" : ""
                }`}
              >
                <span className="min-w-0 flex-1 truncate text-[17px]">{row.label}</span>
                {row.value ? (
                  <span className="shrink-0 text-[17px] text-[var(--muted)] tabular-nums">{row.value}</span>
                ) : null}
                <Chevron />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function IconTile({ children }: { children: React.ReactNode }) {
  return (
    <span
      aria-hidden
      className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-lg bg-[var(--fill)] text-[var(--foreground)]"
    >
      {children}
    </span>
  );
}

function Chevron() {
  return (
    <svg viewBox="0 0 8 14" width="7" height="12" aria-hidden className="shrink-0 text-[var(--muted)] opacity-60">
      <path d="M1.5 1.5L6.5 7l-5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Svg({ children }: { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function ShuffleIcon() {
  return (
    <Svg>
      <path d="M3 7h3.5c2.5 0 3.5 1.5 5 5s2.5 5 5 5H21" />
      <path d="M3 17h3.5c1.4 0 2.3-.5 3-1.4M14 8.4c.7-.9 1.6-1.4 3-1.4H21" />
      <path d="M18 4l3 3-3 3M18 14l3 3-3 3" />
    </Svg>
  );
}

function CalendarIcon() {
  return (
    <Svg>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </Svg>
  );
}

function MegaphoneIcon() {
  return (
    <Svg>
      <path d="M4 10v4a1 1 0 0 0 1 1h3l7 4V5L8 9H5a1 1 0 0 0-1 1z" />
      <path d="M18.5 9.5a3.5 3.5 0 0 1 0 5" />
    </Svg>
  );
}

function PeopleIcon() {
  return (
    <Svg>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8" />
      <path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.6c1.6.6 2.7 2.1 3 4.4" />
    </Svg>
  );
}

function InviteIcon() {
  return (
    <Svg>
      <circle cx="10" cy="8.5" r="3.2" />
      <path d="M4 19c.6-3 2.9-4.8 6-4.8 1.3 0 2.5.3 3.4.9" />
      <path d="M18 13v6M15 16h6" />
    </Svg>
  );
}

function RecoverIcon() {
  return (
    <Svg>
      <circle cx="10" cy="8.5" r="3.2" />
      <path d="M4 19c.6-3 2.9-4.8 6-4.8" />
      <circle cx="17" cy="15" r="2" />
      <path d="M17 17v3.5M17 19h1.5" />
    </Svg>
  );
}

function BuildingIcon() {
  return (
    <Svg>
      <rect x="5" y="3.5" width="14" height="17" rx="1.5" />
      <path d="M9 7.5h2M13 7.5h2M9 11h2M13 11h2M10 20.5v-4h4v4" />
    </Svg>
  );
}

function NumbersIcon() {
  return (
    <Svg>
      <path d="M9 18V6l10-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="16" r="2.5" />
    </Svg>
  );
}
