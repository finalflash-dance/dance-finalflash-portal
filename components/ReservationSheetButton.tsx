"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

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
 * コマの窓に置くボタンと、押すと開く中央の窓 (v1.71)。その日・その所在の画像が無ければ何も出さない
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
   * 大きく出す (v1.83)。空きコマの窓では予約表を見るのが主な用事なので、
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

/** 押したときに広げる倍率。施設の一覧の小さな字がスマホで読める大きさ */
const ZOOM = 2.5;

/**
 * 窓の外側に残す余白と、1枚をまるごと収める高さ (v1.91)。
 * 画面をできるだけ広く使いつつ、下には「外側を押して閉じる」ための余白を親指の幅だけ残す。
 * --sheet-fit は窓の高さから見出しと画像の説明のぶんを引いたもの
 */
const viewerEdges = {
  "--sheet-top": "calc(max(env(safe-area-inset-top), 16px) + 8px)",
  "--sheet-bottom": "calc(max(env(safe-area-inset-bottom), 8px) + 56px)",
  "--sheet-fit": "calc(100dvh - var(--sheet-top) - var(--sheet-bottom) - 84px)",
  paddingTop: "var(--sheet-top)",
  paddingBottom: "var(--sheet-bottom)",
} as React.CSSProperties;

/**
 * 画面の中央に浮かぶガラスの窓 (v1.71)。画像を縦に並べ、押すと押した所を中心に拡大する。
 * 窓の外側を押すと閉じる (バツは置かない。v1.71.1)
 *
 * **body の直下に描く (v1.91)。** 呼ぶ側の窓 (.dialog-float) は backdrop-filter を持ち、
 * その中の position: fixed は画面ではなくその窓が基準になる。中に描くと、空きコマの
 * 小さな窓に閉じ込められて上下が切れていた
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
  const [zoomed, setZoomed] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  /** 拡大・縮小のあとも指の下に残す点。画像の中の割合と、画面の上の位置 */
  const anchor = useRef<{ image: Element; fx: number; fy: number; x: number; y: number } | null>(null);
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

  function toggleZoom(event: React.MouseEvent<HTMLButtonElement>) {
    const image = event.currentTarget.querySelector("img");
    if (image) {
      const box = image.getBoundingClientRect();
      // キーボードで押したときは座標が無いので、画像の真ん中を基準にする
      const byPointer = event.detail > 0;
      const x = byPointer ? event.clientX : box.left + box.width / 2;
      const y = byPointer ? event.clientY : box.top + box.height / 2;
      anchor.current = {
        image,
        fx: (x - box.left) / (box.width || 1),
        fy: (y - box.top) / (box.height || 1),
        x,
        y,
      };
    }
    setZoomed((value) => !value);
  }

  // 大きさが変わった直後、描く前に、押した点が元の位置に来るまで送る
  useLayoutEffect(() => {
    const from = anchor.current;
    const el = scroller.current;
    anchor.current = null;
    if (!from || !el) return;
    const box = from.image.getBoundingClientRect();
    el.scrollLeft += box.left + from.fx * box.width - from.x;
    el.scrollTop += box.top + from.fy * box.height - from.y;
  }, [zoomed]);

  return createPortal(
    <div
      data-no-swipe
      // React のイベントは body の直下に描いても呼んだ側の窓へ上がるので、ここで止める
      onClick={(e) => e.stopPropagation()}
      className="backdrop-in fixed inset-0 z-[70] flex items-center justify-center bg-black/35 px-2"
      style={viewerEdges}
    >
      <button
        type="button"
        aria-label="閉じる"
        tabIndex={-1}
        // 外側をなぞっても後ろの画面を動かさない (2本指の拡大は止めない)
        className="absolute inset-0 h-full w-full cursor-default touch-pinch-zoom"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="dialog-pop glass relative z-10 flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-[24px]"
      >
        <header className="flex shrink-0 items-center px-4 pb-2 pt-3">
          <h2 className="min-w-0 flex-1 truncate text-[17px] font-bold">{title}</h2>
        </header>

        <div ref={scroller} className="min-h-0 flex-1 overflow-auto overscroll-contain px-1.5 pb-1.5">
          {urls === null ? (
            <p className="px-5 py-10 text-center text-[15px] text-[var(--muted)]">読み込み中</p>
          ) : failed ? (
            <p role="alert" className="px-5 py-10 text-center text-[15px] text-[var(--muted)]">
              予約表を読み込めませんでした。通信を確かめてから開き直してください。
            </p>
          ) : (
            <div className="flex flex-col gap-2" style={{ width: zoomed ? `${ZOOM * 100}%` : "100%" }}>
              {sheets.map((sheet, index) => {
                const url = urls[sheet.path];
                const label = `${title} ${index + 1}枚目${sheet.caption ? ` ${sheet.caption}` : ""}`;
                return (
                  <figure key={sheet.id} className="overflow-clip rounded-[18px] bg-white">
                    {sheet.caption ? (
                      <figcaption className="sticky left-0 w-fit px-3 pb-1 pt-2 text-[13px] text-[var(--muted)]">
                        {sheet.caption}
                      </figcaption>
                    ) : null}
                    {url ? (
                      <button
                        type="button"
                        onClick={toggleZoom}
                        aria-label={zoomed ? `${label}を元の大きさに戻す` : `${label}を拡大する`}
                        className={`block w-full ${zoomed ? "cursor-zoom-out" : "cursor-zoom-in"}`}
                      >
                        {/* 署名付きURLの画像なので next/image の最適化は通さない */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={url}
                          alt={label}
                          width={sheet.width ?? undefined}
                          height={sheet.height ?? undefined}
                          // 横幅いっぱいに出す。それで縦が窓に入りきらない形なら、
                          // 1枚がまるごと収まる幅まで縮める (v1.71.2)
                          className="mx-auto block h-auto"
                          style={{ width: sheetImageWidth(sheet, zoomed ? ZOOM : 1) }}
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
    </div>,
    document.body,
  );
}

/** 縦横の大きさが分からない古い画像は、横幅いっぱいに出す */
function sheetImageWidth(sheet: ReservationSheet, zoom: number): string {
  if (!sheet.width || !sheet.height) return "100%";
  return `min(100%, calc(var(--sheet-fit) * ${((sheet.width / sheet.height) * zoom).toFixed(4)}))`;
}
