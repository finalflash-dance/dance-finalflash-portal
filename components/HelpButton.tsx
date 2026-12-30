"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { BUTTON_CLASS } from "@/components/SettingsButton";
import { Sheet } from "@/components/Sheet";
import { START_TOUR_EVENT, hasTour } from "@/components/Tour";
import { fillButtonClass } from "@/components/ui";

/**
 * ? ボタンとヒント (SPEC.md §6.7.9 / v1.55)
 *
 * 開いている画面に合わせて最初の分類タブを選び、
 * 長い文章の代わりにピクトグラムと画面と同じ色のミニ見本で使い方を示す。
 */

type HelpTabId =
  | "calendar"
  | "attendance"
  | "claim"
  | "keys"
  | "numbers"
  | "schedule"
  | "setup"
  | "glossary";

const TABS: { id: HelpTabId; label: string; icon: string }[] = [
  { id: "calendar", label: "カレンダー", icon: "M8 2v3M16 2v3M3 9h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" },
  { id: "attendance", label: "出欠・メモ", icon: "M9 11l3 3 8-8M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" },
  { id: "claim", label: "空き申請", icon: "M12 5v14M5 12h14" },
  { id: "keys", label: "鍵・連絡", icon: "M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z" },
  { id: "numbers", label: "ナンバー", icon: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87" },
  { id: "schedule", label: "日程・折衝", icon: "M4 6h16M4 12h10M4 18h7M18 14v8M14 18h8" },
  { id: "setup", label: "初期設定", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" },
  { id: "glossary", label: "言葉", icon: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" },
];

function tabForPath(pathname: string): HelpTabId {
  if (pathname.startsWith("/keys") || pathname.startsWith("/demo/keys") || pathname.startsWith("/history")) {
    return "keys";
  }
  if (pathname.startsWith("/number-cal") || pathname.startsWith("/numbers") || pathname.startsWith("/demo/number")) {
    return "numbers";
  }
  if (
    pathname.startsWith("/schedule") ||
    pathname.startsWith("/coordinator") ||
    pathname.startsWith("/manage") ||
    pathname.startsWith("/demo/schedule") ||
    pathname.startsWith("/demo/coordinator") ||
    pathname.startsWith("/demo/manage")
  ) {
    return "schedule";
  }
  if (
    pathname.startsWith("/settings") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/demo/settings") ||
    pathname.startsWith("/demo/admin")
  ) {
    return "setup";
  }
  return "calendar";
}

const GLOSSARY: [string, string][] = [
  ["コマ", "練習場所を区切った1回分の時間(例: 18:00〜19:30)。"],
  ["公式練", "折衝がジャンルに割り振ったコマでの練習。"],
  ["空き申請", "空いているコマをジャンル練・ナンバー練に使う申請。"],
  ["スタ練", "ジャンルの誰かがスタジオを取って開く練習。対象ジャンルの全員に出ます。"],
  ["ナンバー", "作品ごとに集まるメンバーと、その練習の日程。"],
  ["1ジャン・2ジャン", "メインのジャンルと、ほかに取っているジャンル(3ジャンまで)。"],
  ["期", "入会した代の番号。ユーザーIDの先頭の数字です。"],
  ["折衝・3役", "練習場所の確保と割り振りをする人(折衝)と、サークル運営をする人(3役)。"],
  ["部門長・コレオ", "どちらも3役が決めます。部門長はジャンルのまとめ役、コレオは行事ごとの作品を作る人です。そのショーケースの練習を足す・直すことができます。"],
  ["オーガナイザー", "イベントを開く人。イベントと締切の登録と、バトル・セッション会の空き申請ができます。"],
];

function Picto({ d }: { d: string }) {
  return (
    <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[var(--fill)] text-[var(--tint)]">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={d} />
      </svg>
    </span>
  );
}

function HelpCard({
  title,
  icon,
  children,
}: {
  title: string;
  icon: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2.5 rounded-2xl bg-[var(--cell)] p-3.5">
      <h3 className="flex items-center gap-2.5 text-[15px] font-bold">
        <Picto d={icon} />
        <span>{title}</span>
      </h3>
      {children}
    </section>
  );
}

export function HelpButton() {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<HelpTabId>(() => tabForPath(pathname));

  const pageTour = hasTour(pathname);
  function openSheet() {
    setTab(tabForPath(pathname));
    setOpen(true);
  }

  function startTour() {
    setOpen(false);
    if (!pageTour) {
      router.push("/?tour=1");
      return;
    }
    window.dispatchEvent(new Event(START_TOUR_EVENT));
  }

  function closeAndGo(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <>
      <button
        type="button"
        aria-label="使い方とヒント"
        onClick={openSheet}
        className={BUTTON_CLASS}
        data-tour="help"
        data-header-action="help"
      >
        <span aria-hidden className="text-[20px] font-bold leading-none">
          ?
        </span>
      </button>

      {open ? (
        <Sheet title="使い方とヒント" onClose={() => setOpen(false)} wide>
          <div className="space-y-4">
            <button type="button" onClick={startTour} className={`${fillButtonClass} gap-2`}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden>
                <path d="M8 5v14l11-7z" />
              </svg>
              {pageTour ? "この画面の使い方ツアーを見る" : "使い方ツアーを見る(ホーム)"}
            </button>

            <div
              role="tablist"
              aria-label="ヒントの分類"
              className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]"
            >
              {TABS.map((t) => {
                const selected = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setTab(t.id)}
                    className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors ${
                      selected
                        ? "bg-[var(--tint-solid)] text-white"
                        : "bg-[var(--cell)] text-[var(--foreground)]"
                    }`}
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d={t.icon} />
                    </svg>
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label} className="space-y-3">
              {tab === "calendar" ? (
                <>
                  <HelpCard title="表示の切り替え" icon="M4 6h16M4 12h16M4 18h16">
                    <div className="inline-flex rounded-xl bg-[var(--fill)] p-1 text-[13px] font-semibold" aria-hidden>
                      <span className="rounded-lg bg-[var(--background)] px-3 py-1">一覧</span>
                      <span className="px-3 py-1 text-[var(--muted)]">時間</span>
                      <span className="px-3 py-1 text-[var(--muted)]">部屋</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-[12px]">
                      <div className="rounded-xl bg-[var(--background)] p-2">
                        <b className="block">一覧</b>
                        <span className="text-[var(--muted)]">開始時刻順</span>
                      </div>
                      <div className="rounded-xl bg-[var(--background)] p-2">
                        <b className="block">時間</b>
                        <span className="text-[var(--muted)]">縦の時間表</span>
                      </div>
                      <div className="rounded-xl bg-[var(--background)] p-2">
                        <b className="block">部屋</b>
                        <span className="text-[var(--muted)]">部屋ごとの表</span>
                      </div>
                    </div>
                  </HelpCard>

                  <HelpCard title="日付の移動" icon="M8 2v3M16 2v3M3 9h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z">
                    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--background)] p-2.5 text-[13px]" aria-hidden>
                      <span className="rounded-full bg-[var(--fill)] px-2.5 py-1 font-semibold">12/9(水) ▾</span>
                      <span className="text-[var(--muted)]">→ 月表示</span>
                      <span className="ml-auto rounded-full bg-[var(--tint-solid)] px-2.5 py-1 text-[12px] font-semibold text-white">今日</span>
                    </div>
                    <div className="grid grid-cols-7 gap-1 rounded-xl bg-[var(--background)] p-2 text-center text-[11px]" aria-hidden>
                      {["日", "月", "火", "水", "木", "金", "土"].map((d, i) => (
                        <div key={d} className="space-y-1">
                          <span className="text-[var(--muted)]">{d}</span>
                          <span className={`mx-auto grid h-6 w-6 place-items-center rounded-full font-bold ${i === 3 ? "bg-[var(--tint-solid)] text-white" : ""}`}>
                            {6 + i}
                          </span>
                          <span className="mx-auto block h-1.5 w-1.5 rounded-full bg-[var(--tint-solid)]" />
                        </div>
                      ))}
                    </div>
                    <p className="text-[13px] text-[var(--muted)]">週の帯・月表示ともに左右スワイプで前後へ移ります。</p>
                  </HelpCard>

                  <HelpCard title="他ジャンル・空きも見る" icon="M3 5h18M6 12h12M10 19h4">
                    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--background)] p-2.5 text-[13px]" aria-hidden>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 py-1 font-semibold">
                        表示
                        <span className="grid h-4 w-4 place-items-center rounded-full bg-[var(--tint-solid)] text-[10px] text-white">2</span>
                      </span>
                      <span className="rounded-full bg-[var(--status-present-bg)] px-2.5 py-1 text-[12px] font-semibold text-[var(--status-present-fg)]">自ジャン ON</span>
                      <span className="rounded-full bg-[var(--fill)] px-2.5 py-1 text-[12px]">他ジャン + 空き</span>
                    </div>
                    <p className="text-[13px] text-[var(--muted)]">イベントと締切は常に出ます。</p>
                  </HelpCard>
                </>
              ) : null}

              {tab === "attendance" ? (
                <>
                  <HelpCard title="出欠を登録" icon="M9 11l3 3 8-8">
                    <div className="grid grid-cols-4 gap-1.5 text-center text-[12px] font-semibold" aria-hidden>
                      <span className="rounded-xl py-2.5 text-white" style={{ backgroundColor: "var(--status-present-solid)" }}>✓ 参加</span>
                      <span className="rounded-xl bg-[var(--background)] py-2.5 text-[var(--status-partial-fg)]">⏰ 遅刻</span>
                      <span className="rounded-xl bg-[var(--background)] py-2.5 text-[var(--status-partial-fg)]">↩ 早退</span>
                      <span className="rounded-xl bg-[var(--background)] py-2.5 text-[var(--status-absent-fg)]">✕ 欠席</span>
                    </div>
                    <div className="space-y-1.5 rounded-xl bg-[var(--background)] p-2.5 text-[12px]" aria-hidden>
                      <div className="flex h-2 overflow-hidden rounded-full bg-[var(--fill)]">
                        <span className="w-3/5" style={{ backgroundColor: "var(--status-present-solid)" }} />
                        <span className="w-1/5" style={{ backgroundColor: "var(--status-partial-solid)" }} />
                        <span className="w-1/5" style={{ backgroundColor: "var(--status-absent-solid)" }} />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <span className="rounded-full bg-[var(--fill)] px-2 py-0.5">授業</span>
                        <span className="rounded-full bg-[var(--fill)] px-2 py-0.5">バイト</span>
                        <span className="rounded-full bg-[var(--fill)] px-2 py-0.5">体調不良</span>
                      </div>
                    </div>
                    <p className="text-[13px] text-[var(--muted)]">1月からの練習は、最初から参加になっています。来られないときや遅れるときだけ、予定を押して変えます。理由も添えられます。</p>
                  </HelpCard>

                  <HelpCard title="練習メモ(誰でも編集)" icon="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z">
                    <div className="rounded-xl bg-[var(--background)] p-2.5 text-[13px]" aria-hidden>
                      <p>持ち物: 上履き・水 / 18:50 ロビー集合</p>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--muted)]">
                        <span>✎ 22BREAKたろう・12/9 21:05</span>
                        <span className="font-semibold text-[var(--tint)]">編集</span>
                      </div>
                    </div>
                    <p className="text-[13px] text-[var(--muted)]">現役なら誰でも書けます(1000文字まで)。</p>
                  </HelpCard>
                </>
              ) : null}

              {tab === "claim" ? (
                <>
                  <HelpCard title="空き時間の申請" icon="M12 5v14M5 12h14">
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--fill)] p-1 text-center text-[13px] font-semibold" aria-hidden>
                      <span className="rounded-lg bg-[var(--background)] py-1.5">ジャンル練(1〜3ジャン)</span>
                      <span className="py-1.5 text-[var(--muted)]">ナンバー練(所属)</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold" aria-hidden>
                      <span className="flex-1 rounded-xl bg-[var(--background)] p-2 text-center">1. 空きを押す</span>
                      <span className="text-[var(--muted)]">→</span>
                      <span className="flex-1 rounded-xl bg-[var(--background)] p-2 text-center">2. 時間を選ぶ</span>
                      <span className="text-[var(--muted)]">→</span>
                      <span className="flex-1 rounded-xl bg-[var(--background)] p-2 text-center">3. 全員へ反映</span>
                    </div>
                    <p className="text-[13px] text-[var(--muted)]">同じ場所・同じ時間の重複申請は自動で防がれます。</p>
                  </HelpCard>

                  <HelpCard title="申請できる部屋" icon="M3 21h18M5 21V7l7-4 7 4v14">
                    <div className="flex flex-wrap gap-1.5 text-[12px] font-semibold" aria-hidden>
                      <span className="rounded-xl bg-[var(--background)] px-3 py-1.5">7号館 いま〜19:30</span>
                      <span className="rounded-xl bg-[var(--background)] px-3 py-1.5">フレスコ 18:00〜21:00</span>
                    </div>
                    <p className="text-[13px] text-[var(--muted)]">今日の空きはホーム上段、別日は「部屋」または「表示→空き」から申請できます。</p>
                  </HelpCard>
                </>
              ) : null}

              {tab === "keys" ? (
                <>
                  <HelpCard title="練習場所の開け閉め" icon="M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z">
                    <div className="flex items-center gap-3 rounded-xl bg-[var(--background)] p-2.5 text-[13px]" aria-hidden>
                      <span className="grid h-9 w-9 place-items-center rounded-full text-white" style={{ backgroundColor: "var(--status-present-solid)" }}>🔓</span>
                      <div className="min-w-0 flex-1">
                        <b className="block">開いています</b>
                        <span className="text-[12px] text-[var(--muted)]">押すと「閉めました」に切替</span>
                      </div>
                      <span className="rounded-full bg-[var(--fill)] px-2.5 py-1 text-[11px] font-semibold text-[var(--tint)]">8秒 取り消す</span>
                    </div>
                    <p className="text-[13px] text-[var(--muted)]">開けた・閉めたの報告は現役全員に通知が届きます。</p>
                  </HelpCard>

                  <HelpCard title="部室の鍵のリレー" icon="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zM15.5 7.5l2.5 2.5">
                    <div className="flex items-center gap-2 rounded-xl bg-[var(--background)] p-2.5 text-[12px]" aria-hidden>
                      <span className="rounded-lg bg-[var(--fill)] px-2 py-1 text-[var(--muted)]">前の人</span>
                      <span className="text-[var(--tint)]">──🔑──▶</span>
                      <span className="rounded-lg bg-[var(--tint-solid)] px-2.5 py-1 font-semibold text-white">今の所持者</span>
                      <span className="ml-auto rounded-full bg-[var(--fill)] px-2.5 py-1 font-semibold">受け取った</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => closeAndGo("/keys/room")} className="h-9 rounded-full bg-[var(--background)] px-3.5 text-[13px] font-semibold text-[var(--tint)]">
                        練習場所を開く
                      </button>
                      <button type="button" onClick={() => closeAndGo("/keys/club-key")} className="h-9 rounded-full bg-[var(--background)] px-3.5 text-[13px] font-semibold text-[var(--tint)]">
                        部室の鍵を開く
                      </button>
                    </div>
                  </HelpCard>
                </>
              ) : null}

              {tab === "numbers" ? (
                <>
                  <HelpCard title="ナンバー・スタ練" icon="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2">
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--fill)] p-1 text-center text-[13px] font-semibold" aria-hidden>
                      <span className="rounded-lg bg-[var(--background)] py-1.5">ナンバー</span>
                      <span className="py-1.5 text-[var(--muted)]">ジャンル練(スタ練)</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold" aria-hidden>
                      <span className="flex-1 rounded-xl bg-[var(--background)] p-2 text-center">① メンバー</span>
                      <span className="text-[var(--muted)]">→</span>
                      <span className="flex-1 rounded-xl bg-[var(--background)] p-2 text-center">② 練習予定</span>
                      <span className="text-[var(--muted)]">→</span>
                      <span className="flex-1 rounded-xl bg-[var(--background)] p-2 text-center">③ 出欠表</span>
                    </div>
                  </HelpCard>

                  <HelpCard title="ナンバー名の見え方" icon="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z">
                    <div className="grid grid-cols-2 gap-2 text-[12px]" aria-hidden>
                      <div className="rounded-xl bg-[var(--background)] p-2.5">
                        <span className="text-[var(--muted)]">メンバー・3役</span>
                        <b className="mt-0.5 block">作品名を表示</b>
                      </div>
                      <div className="rounded-xl bg-[var(--background)] p-2.5">
                        <span className="text-[var(--muted)]">それ以外</span>
                        <b className="mt-0.5 block">「ナンバー練」</b>
                      </div>
                    </div>
                    <button type="button" onClick={() => closeAndGo("/number-cal")} className="h-9 rounded-full bg-[var(--background)] px-3.5 text-[13px] font-semibold text-[var(--tint)]">
                      ナンバーを開く
                    </button>
                  </HelpCard>
                </>
              ) : null}

              {tab === "schedule" ? (
                <>
                  <HelpCard title="日程調整の回答" icon="M9 11l3 3 8-8M4 6h16M4 18h16">
                    <div className="flex items-center gap-2 text-[13px] font-bold" aria-hidden>
                      <span className="rounded-xl px-3 py-1.5 text-white" style={{ backgroundColor: "var(--status-present-solid)" }}>○ 出られる</span>
                      <span className="text-[var(--muted)]">→</span>
                      <span className="rounded-xl px-3 py-1.5 text-white" style={{ backgroundColor: "var(--status-partial-solid)" }}>△ 避けたい</span>
                      <span className="text-[var(--muted)]">→</span>
                      <span className="rounded-xl px-3 py-1.5 text-white" style={{ backgroundColor: "var(--status-absent-solid)" }}>× 無理</span>
                    </div>
                    <p className="text-[13px] text-[var(--muted)]">コマを押すたびに切り替わります。曜日ごとの一括入力もあります。</p>
                  </HelpCard>

                  <HelpCard title="折衝の流れ" icon="M4 6h16M4 12h10M4 18h7">
                    <div className="grid grid-cols-2 gap-1.5 text-center text-[12px] font-semibold sm:grid-cols-4" aria-hidden>
                      {["1 予約を入れる", "2 希望を集める", "3 割り振る", "4 公開する"].map((s) => (
                        <span key={s} className="rounded-lg bg-[var(--background)] px-1.5 py-2">{s}</span>
                      ))}
                    </div>
                    <p className="text-[13px] text-[var(--muted)]">案のコマを押すと、9ジャンルの点数と採用理由を見られます。</p>
                  </HelpCard>
                </>
              ) : null}

              {tab === "setup" ? (
                <>
                  <HelpCard title="ホーム画面に追加" icon="M12 16V4M7 9l5-5 5 5M5 20h14">
                    <div className="grid gap-1.5 text-[12px] sm:grid-cols-2" aria-hidden>
                      <div className="rounded-xl bg-[var(--background)] p-2.5">
                        <b className="block">iPhone(Safari)</b>
                        <span className="text-[var(--muted)]">共有(□↑) → ホーム画面に追加</span>
                      </div>
                      <div className="rounded-xl bg-[var(--background)] p-2.5">
                        <b className="block">Android(Chrome)</b>
                        <span className="text-[var(--muted)]">右上の ⋮ → ホーム画面に追加</span>
                      </div>
                    </div>
                  </HelpCard>

                  <HelpCard title="通知とスマホのカレンダー" icon="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0">
                    <div className="flex flex-wrap gap-1.5 text-[12px] font-semibold" aria-hidden>
                      <span className="rounded-full bg-[var(--tint-solid)] px-3 py-1.5 text-white">この端末で通知を受け取る</span>
                      <span className="rounded-full bg-[var(--background)] px-3 py-1.5 text-[var(--tint)]">iPhone / Mac に追加</span>
                      <span className="rounded-full bg-[var(--background)] px-3 py-1.5 text-[var(--tint)]">Google に追加</span>
                    </div>
                    <p className="text-[13px] text-[var(--muted)]">通知はホーム画面に追加したアイコンから開くとオンにできます。</p>
                    <Link
                      href="/settings"
                      onClick={() => setOpen(false)}
                      className="inline-flex h-9 items-center rounded-full bg-[var(--background)] px-3.5 text-[13px] font-semibold text-[var(--tint)]"
                    >
                      設定を開く
                    </Link>
                  </HelpCard>
                </>
              ) : null}

              {tab === "glossary" ? (
                <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {GLOSSARY.map(([word, meaning]) => (
                    <div key={word} className="rounded-2xl bg-[var(--cell)] px-3.5 py-2.5">
                      <dt className="text-[14px] font-bold">{word}</dt>
                      <dd className="mt-0.5 text-[13px] leading-snug text-[var(--muted)]">{meaning}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          </div>
        </Sheet>
      ) : null}
    </>
  );
}
