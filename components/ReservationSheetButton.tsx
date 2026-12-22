"use client";

import { useEffect, useMemo, useState } from "react";

import {
  RESERVATION_SHEET_BUCKET,
  RESERVATION_SHEET_COLUMNS,
  RESERVATION_SHEET_URL_SECONDS,
  sectionsForLocation,
  sheetCoversDate,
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
 * コマの窓に置くボタンと、押すと開く中央の窓 (v1.71 で全画面から変更)。その日・その所在の画像が無ければ何も出さない
 * (v1.72 から、写っている日を持つ画像はその日が入るときだけ出す)
 * (0040 が無い DB でも読めないだけで、ボタンが出ないだけになる)。
 */
export function ReservationSheetButton({
  date,
  location,
  sections: givenSections,
  prominent = false,
}: {
  date: DateString;
  /** 予定の場所 (部屋の名前。まとめた練習は「・」でつないだもの) */
  location?: string;
  /** 所在が分かっているとき (空き申請の窓) はこちらを渡す */
  sections?: string[];
  /**
   * 大きく出す (v1.82)。空きコマの窓では予約表を見るのが主な用事なので、
   * 申請のボタンより目立たせる (Haru「基本予約票が見えるボタンを大きくして」)
   */
  prominent?: boolean;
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
      .select(RESERVATION_SHEET_COLUMNS)
      .eq("month", month)
      .overlaps("sections", wanted)
      .then(({ data, error }) => {
        if (cancelled) return;
        // 表が無い DB (0040・0041 の前) や読めないときは、ボタンを出さないだけにする
        const list = error ? [] : ((data ?? []) as ReservationSheet[]);
        setSheets(sortSheets(list.filter((sheet) => sheetCoversDate(sheet, date))));
      });
    return () => {
      cancelled = true;
    };
  }, [date, month, sectionKey]);

  if (sheets.length === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          prominent
            ? "mt-4 flex w-full items-center gap-3 rounded-2xl bg-[var(--primary)] px-4 py-4 text-left text-[17px] font-bold text-[var(--primary-fg)] active:opacity-80"
            : "mt-3 flex w-full items-center gap-2 rounded-xl bg-[var(--cell)] px-3.5 py-2.5 text-left text-[15px] font-semibold text-[var(--tint)] active:opacity-70"
        }
      >
        <svg viewBox="0 0 24 24" width={prominent ? 20 : 16} height={prominent ? 20 : 16} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" />
        </svg>
        <span className="flex-1">施設の予約表</span>
        <span className={`text-[13px] font-normal tabular-nums ${prominent ? "opacity-80" : "text-[var(--muted)]"}`}>{sheets.length}枚</span>
        <span aria-hidden className={prominent ? "opacity-80" : "text-[var(--muted)]"}>›</span>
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

/**
 * 画面の中央に浮かぶガラスの窓 (v1.71)。画像を縦に並べ、押すと2倍に拡大する。
 * 窓の外側を押すと閉じる (バツは置かない。v1.71.1)
 */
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
    // 画面の中央に浮かぶガラスの窓 (v1.71)。外側を押すと閉じる (バツは置かない。v1.71.1)
    <div
      data-no-swipe
      className="backdrop-in fixed inset-0 z-[70] flex items-center justify-center bg-black/35 px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-[max(env(safe-area-inset-top),12px)]"
    >
      <button
        type="button"
        aria-label="閉じる"
        tabIndex={-1}
        className="absolute inset-0 h-full w-full cursor-default"
        onClick={(e) => {
          // 下の出欠の窓まで閉じないよう、ここで止める
          e.stopPropagation();
          onClose();
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="dialog-pop glass relative z-10 flex max-h-[86dvh] w-full max-w-xl flex-col overflow-hidden rounded-[28px]"
      >
        <header className="flex shrink-0 items-center px-5 pb-3 pt-4">
          <h2 className="min-w-0 flex-1 truncate text-[17px] font-bold">{title}</h2>
        </header>

        <div className="min-h-0 flex-1 overflow-auto px-3 pb-3">
          {urls === null ? (
            <p className="px-5 py-10 text-center text-[15px] text-[var(--muted)]">読み込み中</p>
          ) : failed ? (
            <p role="alert" className="px-5 py-10 text-center text-[15px] text-[var(--muted)]">
              予約表を読み込めませんでした。通信を確かめてから開き直してください。
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {sheets.map((sheet, index) => {
                const url = urls[sheet.path];
                const isZoomed = zoomed === sheet.id;
                const label = `${title} ${index + 1}枚目${sheet.caption ? ` ${sheet.caption}` : ""}`;
                return (
                  <figure key={sheet.id} className={`rounded-2xl bg-white ${isZoomed ? "overflow-x-auto" : "overflow-hidden"}`}>
                    {sheet.caption ? (
                      <figcaption className="px-3 pb-1 pt-2 text-[13px] text-[var(--muted)]">{sheet.caption}</figcaption>
                    ) : null}
                    {url ? (
                      <button
                        type="button"
                        onClick={() => setZoomed(isZoomed ? null : sheet.id)}
                        aria-label={isZoomed ? `${label}を元の大きさに戻す` : `${label}を拡大する`}
                        className={`block ${isZoomed ? "cursor-zoom-out" : "w-full cursor-zoom-in"}`}
                        style={isZoomed ? { width: "200%" } : undefined}
                      >
                        {/* 署名付きURLの画像なので next/image の最適化は通さない */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={url}
                          alt={label}
                          width={sheet.width ?? undefined}
                          height={sheet.height ?? undefined}
                          // 拡大していないときは1枚がまるごと窓に収まるように縮める (v1.71.2)
                          className={
                            isZoomed
                              ? "block h-auto w-full"
                              : "mx-auto block h-auto max-h-[calc(86dvh-88px)] w-auto max-w-full object-contain"
                          }
                        />
                      </button>
                    ) : (
                      <p className="px-5 py-6 text-center text-[14px] text-[var(--muted)]">{label}を読み込めませんでした</p>
                    )}
                  </figure>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
