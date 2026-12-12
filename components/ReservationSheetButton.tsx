"use client";

import { useEffect, useMemo, useState } from "react";

import {
  RESERVATION_SHEET_BUCKET,
  RESERVATION_SHEET_URL_SECONDS,
  sectionsForLocation,
  sortSheets,
  sheetViewerTitle,
  type ReservationSheet,
} from "@/lib/reservation-sheets";
import { useRooms } from "@/lib/rooms";
import { createClient } from "@/lib/supabase/client";
import { startOfMonth } from "@/lib/time";
import type { DateString } from "@/lib/types";

/**
 * 施設の予約表 (SPEC.md §6.11 / v1.70)
 *
 * コマの窓に置くボタンと、押すと開く全画面。職員に見せるための画面なので、
 * 黒い地に画像だけを大きく出す。その月・その所在の画像が無ければ何も出さない
 * (0040 が無い DB でも読めないだけで、ボタンが出ないだけになる)。
 */
export function ReservationSheetButton({
  date,
  location,
  sections: givenSections,
}: {
  date: DateString;
  /** 予定の場所 (部屋の名前。まとめた練習は「・」でつないだもの) */
  location?: string;
  /** 所在が分かっているとき (空き申請の窓) はこちらを渡す */
  sections?: string[];
}) {
  const rooms = useRooms();
  const sections = useMemo(
    () => givenSections ?? sectionsForLocation(location ?? "", rooms),
    [givenSections, location, rooms],
  );
  const sectionKey = sections.join("|");
  const month = startOfMonth(date);
  const [sheets, setSheets] = useState<ReservationSheet[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const wanted = sectionKey === "" ? [] : sectionKey.split("|");
    if (wanted.length === 0) {
      setSheets([]);
      return;
    }
    let cancelled = false;
    const supabase = createClient();
    void supabase
      .from("reservation_sheets")
      .select("id, month, sections, path, caption, sort_order, width, height, created_at")
      .eq("month", month)
      .overlaps("sections", wanted)
      .then(({ data, error }) => {
        if (cancelled) return;
        // 表が無い DB (0040 の前) や読めないときは、ボタンを出さないだけにする
        setSheets(error ? [] : sortSheets((data ?? []) as ReservationSheet[]));
      });
    return () => {
      cancelled = true;
    };
  }, [month, sectionKey]);

  if (sheets.length === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 flex w-full items-center gap-2 rounded-xl bg-[var(--cell)] px-3.5 py-2.5 text-left text-[15px] font-semibold text-[var(--tint)] active:opacity-70"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" />
        </svg>
        <span className="flex-1">施設の予約表</span>
        <span className="text-[13px] font-normal text-[var(--muted)] tabular-nums">{sheets.length}枚</span>
        <span aria-hidden className="text-[var(--muted)]">›</span>
      </button>
      {open ? (
        <ReservationSheetViewer
          sheets={sheets}
          title={sheetViewerTitle(sections, month)}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** 黒い地の全画面。画像を縦に並べ、押すと2倍に拡大する */
export function ReservationSheetViewer({
  sheets,
  title,
  onClose,
}: {
  sheets: readonly ReservationSheet[];
  title: string;
  onClose: () => void;
}) {
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState<string | null>(null);
  const pathKey = sheets.map((sheet) => sheet.path).join("|");

  useEffect(() => {
    let cancelled = false;
    const paths = pathKey.split("|").filter(Boolean);
    const supabase = createClient();
    // デモの手元の環境には Storage が無い
    if (!("storage" in supabase) || paths.length === 0) {
      setUrls({});
      return;
    }
    void supabase.storage
      .from(RESERVATION_SHEET_BUCKET)
      .createSignedUrls(paths, RESERVATION_SHEET_URL_SECONDS)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setFailed(true);
          setUrls({});
          return;
        }
        const next: Record<string, string> = {};
        for (const item of data ?? []) {
          if (item.path && item.signedUrl) next[item.path] = item.signedUrl;
        }
        setUrls(next);
      });
    return () => {
      cancelled = true;
    };
  }, [pathKey]);

  // 下の出欠の窓まで閉じないよう、Esc は先に受けて止める
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <div
      data-no-swipe
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[70] flex flex-col bg-black text-white"
    >
      <header className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-[max(env(safe-area-inset-top),12px)]">
        <button
          type="button"
          onClick={onClose}
          aria-label="閉じる"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/15 active:bg-white/25"
        >
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>
        <h2 className="min-w-0 flex-1 truncate text-[17px] font-bold">{title}</h2>
      </header>

      <div className="safe-bottom min-h-0 flex-1 overflow-auto">
        {urls === null ? (
          <p className="px-5 py-10 text-center text-[15px] text-white/70">読み込み中</p>
        ) : failed ? (
          <p role="alert" className="px-5 py-10 text-center text-[15px] text-white/80">
            予約表を読み込めませんでした。通信を確かめてから開き直してください。
          </p>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-3 pb-6">
            {sheets.map((sheet, index) => {
              const url = urls[sheet.path];
              const isZoomed = zoomed === sheet.id;
              const label = `${title} ${index + 1}枚目${sheet.caption ? ` ${sheet.caption}` : ""}`;
              return (
                <figure key={sheet.id} className={isZoomed ? "overflow-x-auto" : ""}>
                  {sheet.caption ? (
                    <figcaption className="px-4 pb-1 text-[13px] text-white/70">{sheet.caption}</figcaption>
                  ) : null}
                  {url ? (
                    <button
                      type="button"
                      onClick={() => setZoomed(isZoomed ? null : sheet.id)}
                      aria-label={isZoomed ? `${label}を元の大きさに戻す` : `${label}を拡大する`}
                      className="block cursor-zoom-in"
                      style={{ width: isZoomed ? "200%" : "100%" }}
                    >
                      {/* 署名付きURLの画像なので next/image の最適化は通さない */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={url}
                        alt={label}
                        width={sheet.width ?? undefined}
                        height={sheet.height ?? undefined}
                        className="block h-auto w-full"
                      />
                    </button>
                  ) : (
                    <p className="px-5 py-6 text-center text-[14px] text-white/70">{label}を読み込めませんでした</p>
                  )}
                </figure>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
