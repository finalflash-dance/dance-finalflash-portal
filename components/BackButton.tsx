"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { closeSettings } from "@/components/SettingsButton";
import { cameByReturn, isTabPath, markReturnNavigation, noteArrival } from "@/lib/back-navigation";

/**
 * ヘッダー左上の戻るボタン (SPEC §6.7.13 / v1.31.8 → v1.31.9)。
 *
 * **どの画面でも同じ場所 (ヘッダーの左上) に出す** (v1.31.9)。画面ごとに
 * 本文の頭へ置いていたときは、画面によって高さがずれて探す手間があった。
 * 高さ 44px (iOS の押しやすい大きさ)・文字 16px。矢印と文字の組をボタンの
 * 真ん中に置く (左右の余白をそろえる)。
 *
 * どこへ戻るかは画面で決まる。タブの画面 (ホーム・ナンバー) では出さない。
 */
/** 折衝の手順の画面 (?step=) から、折衝の最初の画面へ戻すときに送る (v1.67) */
export const COORDINATOR_OVERVIEW_EVENT = "coordinator-overview";

/** 運営のまとめ (/staff。v1.67) から開く画面。戻ると運営のまとめへ */
function isStaffChildPath(path: string): boolean {
  return (
    path === "/manage" ||
    path.startsWith("/admin") ||
    path.startsWith("/coordinator") ||
    path === "/invites" ||
    path === "/staff/numbers"
  );
}

/** 運営のまとめそのもの。ホームからも設定からも入るので、入る前の画面へ戻る */
function isStaffPath(pathname: string): boolean {
  return pathname.replace(/^\/demo(?=\/)/, "") === "/staff";
}

export function backTarget(pathname: string): { href: string; label: string } | null {
  const path = pathname.replace(/^\/demo(?=\/)/, "");
  if (path === "/settings") return { href: "/", label: "戻る" };
  if (path.startsWith("/keys") || path === "/notifications") return { href: "/", label: "戻る" };
  // ナンバーの空き時間はそのナンバーの画面へ (§6.3)
  const freeOf = path.match(/^(\/numbers\/[^/]+)\/free$/);
  if (freeOf) return { href: freeOf[1], label: "ナンバー" };
  if (path.startsWith("/numbers/") || path === "/number") {
    return { href: "/number-cal", label: "ナンバー" };
  }
  // 日程調整はホーム (メンバー) からも設定 (折衝・3役) からも来るので、来た画面へ戻る
  if (path === "/schedule" || path === "/schedule/plan") return { href: "/", label: "戻る" };
  // 練習場所の使用記録はホームの行からも運営のまとめからも来る (v1.68。戻るが無く、ホームに戻れなかった)
  if (path === "/history") return { href: "/", label: "戻る" };
  if (isStaffChildPath(path)) return { href: "/staff", label: "運営" };
  if (isStaffPath(pathname)) {
    return { href: "/settings", label: "設定" };
  }
  return null;
}

/**
 * 運営の画面に入る前にいた画面 (v1.43)。ホームからも設定からも入るので、
 * 入る前の画面を覚えておく (運営の中の 折衝 ↔ イベント ↔ 管理者 の行き来で
 * 履歴が伸びるため、`router.back()` では運営の別の画面に戻ってしまう)
 */
const staffReturn: { href: string; label: string } = {
  href: "/settings",
  label: "設定",
};

/**
 * 来た画面へ戻す画面 (v1.32.7)。お知らせ・鍵と連絡はホームのベルや欄からだけでなく、
 * ナンバーの画面などからも開くので、ホームへ決め打ちで戻すと来た画面を見失う。
 * 日程調整はホーム (メンバー) からも設定 (折衝・3役) からも来る
 */
const BACK_TO_PREVIOUS = [
  "/keys/room",
  "/keys/club-key",
  "/notifications",
  "/schedule",
  "/schedule/plan",
  "/history",
];

/**
 * このアプリの中で画面を移った回数。0 のとき (通知・URL直打ちで直接開いた) は
 * `router.back()` を使わない — **サイトの外へ出てしまう**。レイアウトは
 * 作り直されないので、モジュールに持てば移動をまたいで残る
 */
let inAppNavigations = -1;

/** 1つ前に開いていた画面 (v1.68。運営のまとめから開いた画面を「入る前の画面」と取り違えないため) */
let previousPath: string | null = null;

function isStaffArea(bare: string): boolean {
  return bare === "/staff" || isStaffChildPath(bare);
}

/** 丸いガラスの ‹ だけ (v1.67。Figma「UI案 v4」。行き先の名前は読み上げにだけ渡す) */
const CLASS_NAME =
  "glass glass-press grid h-11 w-11 place-items-center rounded-full text-[var(--foreground)]";

export function BackButton() {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    inAppNavigations += 1;
    noteArrival(pathname);
    const bare = pathname.replace(/^\/demo(?=\/)/, "");
    const prev = previousPath;
    previousPath = bare;
    // 運営のまとめ (とその中の画面) から開いた画面は「入る前の画面」にしない (v1.68)。
    // 使用記録を運営のまとめから開いて戻ると、運営のまとめの戻るが使用記録を指し、
    // 使用記録の戻る (来た画面へ) と行き来が止まらなかった
    if (!isStaffArea(bare) && (isTabPath(bare) || !(prev !== null && isStaffArea(prev)))) {
      staffReturn.href = `${pathname}${window.location.search}`;
      staffReturn.label = bare === "/settings" ? "設定" : "戻る";
    }
  }, [pathname]);
  const baseTarget = backTarget(pathname);
  if (!baseTarget) return null;
  const target = isStaffPath(pathname) ? staffReturn : baseTarget;

  const content = (
    <>
      <svg viewBox="0 0 10 18" width="10" height="17" aria-hidden className="mr-0.5 shrink-0">
        <path
          d="M8.5 1.5L1.5 9l7 7.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="sr-only">{target.label}へ戻る</span>
    </>
  );

  // ナンバーの画面はナンバータブ・ホームのカレンダー・運営の進行中のナンバーから開くので、来た画面へ戻す (v1.68)
  const barePath = pathname.replace(/^\/demo(?=\/)/, "");
  if (BACK_TO_PREVIOUS.includes(barePath) || barePath.startsWith("/numbers/")) {
    return (
      <button
        type="button"
        onClick={() => {
          // 戻るとして push で着いた画面で router.back() すると、送ってきた画面へ戻って行き来が止まらない (v1.68)
          if (inAppNavigations > 0 && !cameByReturn()) router.back();
          else {
            markReturnNavigation(target.href);
            router.push(target.href);
          }
        }}
        className={CLASS_NAME}
        data-header-action="back"
        data-header-label={target.label}
      >
        {content}
      </button>
    );
  }
  // 設定はどこからでも開けるので、右上の ✕ と同じく入る前の画面へ戻る
  if (pathname === "/settings" || pathname === "/demo/settings") {
    return (
      <button
        type="button"
        onClick={() => closeSettings(router)}
        className={CLASS_NAME}
        data-header-action="back"
        data-header-label={target.label}
      >
        {content}
      </button>
    );
  }
  return (
    <Link
      href={target.href}
      prefetch
      onClick={(event) => {
        // 折衝の手順の画面では、運営のまとめではなく「◯月の練習」へ戻す
        const bare = pathname.replace(/^\/demo(?=\/)/, "");
        if (bare === "/coordinator" && new URLSearchParams(window.location.search).has("step")) {
          event.preventDefault();
          window.dispatchEvent(new Event(COORDINATOR_OVERVIEW_EVENT));
          return;
        }
        markReturnNavigation(target.href);
      }}
      className={CLASS_NAME}
      data-header-action="back"
      data-header-label={target.label}
    >
      {content}
    </Link>
  );
}
