"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { BUTTON_CLASS } from "@/components/SettingsButton";
import { onUnreadChange } from "@/lib/unread-notifications";

/**
 * お知らせのベル (SPEC.md §6.7.13 / v1.31)
 *
 * ホームのお知らせ欄をやめ、ここに未読の数を出す。押すと /notifications。
 * 数はレイアウトがサーバーで数える。ただしレイアウトは画面を移っても描き直されない
 * ので、読んだぶんはその場で減らし、数え直した値が届いたらそちらに合わせる。
 */
export function BellButton({
  unread: counted,
  countedAt,
}: {
  unread: number;
  /** サーバーが数えた時刻。同じ数でも、数え直したことが分かるように渡す */
  countedAt: number;
}) {
  const pathname = usePathname();
  const [unread, setUnread] = useState(counted);
  useEffect(() => setUnread(counted), [counted, countedAt]);
  useEffect(
    () => onUnreadChange((change) => setUnread((n) => Math.max(0, n + change))),
    [],
  );
  const active = pathname === "/notifications";
  return (
    <Link
      href={active ? "/" : "/notifications"}
      aria-label={unread > 0 ? `お知らせ(未読${unread}件)` : "お知らせ"}
      className={`${BUTTON_CLASS} relative`}
      data-tour="bell"
      // iOS アプリでは本物のガラスのボタンが代わりに押す (components/NativeHeader.tsx)
      data-header-action="bell"
      data-header-badge={unread}
    >
      <svg
        width="21"
        height="21"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {unread > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--danger-solid)] px-1 text-[11px] font-bold text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}
