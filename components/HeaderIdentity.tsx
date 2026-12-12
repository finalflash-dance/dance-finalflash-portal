"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { backTarget } from "@/components/BackButton";

/**
 * ヘッダー左のユーザー名と役職 (SPEC §6.7.13)。
 *
 * **タブの画面 (ホーム・ナンバー) でだけ出す** (v1.32.7)。戻るボタンが出る
 * 画面で戻るボタンの隣に名前が並ぶと、「何の画面か」より「誰の画面か」が
 * 目に入る (iOS のナビゲーションバーは、左上が戻る・その先が画面の名前)。
 *
 * **押すとホームへ戻る** (v1.68。Haru「左上の名前をタップしたらホーム画面に戻れる仕様にしてもいいかも」)。
 * ホームで押したときは一番上へ戻す。
 */
export function HeaderIdentity({
  username,
  roleLabel,
}: {
  username: string;
  roleLabel: string | null;
}) {
  const pathname = usePathname();
  if (backTarget(pathname)) return null;
  const home = pathname === "/" || pathname === "/demo" || pathname === "/demo/calendar";
  return (
    <Link
      href={pathname.startsWith("/demo") ? "/demo/calendar" : "/"}
      prefetch
      aria-label={`${username}${roleLabel ? ` ${roleLabel}` : ""} ホームへ`}
      onClick={(event) => {
        if (!home) return;
        event.preventDefault();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
      className="block min-w-0 rounded-lg active:opacity-60"
    >
      <p className="truncate text-[15px] font-bold">{username}</p>
      {roleLabel ? <p className="text-[13px] text-[var(--muted)]">{roleLabel}</p> : null}
    </Link>
  );
}
