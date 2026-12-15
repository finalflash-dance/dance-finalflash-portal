"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ReservationSheetViewer } from "@/components/ReservationSheetButton";
import { ErrorMessage, GroupHeader, buttonClass, groupClass } from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import { dbErrorMessage } from "@/lib/error-message";
import {
  RESERVATION_SHEET_BUCKET,
  RESERVATION_SHEET_COLUMNS,
  RESERVATION_SHEET_URL_SECONDS,
  fitWithin,
  moveSheet,
  sheetDateLabel,
  sheetPath,
  sheetViewerTitle,
  sortSheets,
  type ReservationSheet,
} from "@/lib/reservation-sheets";
import { useRoomSections } from "@/lib/rooms";
import { isMissingRelation } from "@/lib/schema-errors";
import { createClient } from "@/lib/supabase/client";
import { endOfMonth } from "@/lib/time";
import { showToast } from "@/lib/toast";
import type { DateString } from "@/lib/types";

/**
 * 予約表の画像 (SPEC.md §6.2 Step1-5 / §6.11 / v1.70)
 *
 * 職員に見せる施設の予約一覧のスクショを、月ごとに置く。
 * 1枚に学内の複数の所在が写ることがあるので、所在は複数選べる。
 * 学内の一覧は1か月が何枚にも分かれるので、写っている日 (から・まで) も持てる (v1.72)。
 * 送る前に長辺1600pxの JPEG に縮める (Storage の無料枠に収めるため。§5.3)。
 */
export function ReservationSheetsSection({ month }: { month: DateString }) {
  const sections = useRoomSections();
  const fileInput = useRef<HTMLInputElement>(null);
  const [sheets, setSheets] = useState<ReservationSheet[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<ReservationSheet | null>(null);
  const monthNumber = Number(month.slice(5, 7));
  const monthEnd = endOfMonth(month);
  const datesBackwards = dateFrom !== "" && dateTo !== "" && dateFrom > dateTo;

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data, error: loadError } = await supabase
      .from("reservation_sheets")
      .select(RESERVATION_SHEET_COLUMNS)
      .eq("month", month);
    if (loadError) {
      if (isMissingRelation(loadError)) setMissing(true);
      else setError(dbErrorMessage("予約表を読み込めませんでした", loadError));
      setSheets([]);
      return;
    }
    const list = sortSheets((data ?? []) as ReservationSheet[]);
    setSheets(list);
    if (!("storage" in supabase) || list.length === 0) {
      setThumbs({});
      return;
    }
    const { data: signed } = await supabase.storage
      .from(RESERVATION_SHEET_BUCKET)
      .createSignedUrls(
        list.map((sheet) => sheet.path),
        RESERVATION_SHEET_URL_SECONDS,
      );
    const next: Record<string, string> = {};
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) next[item.path] = item.signedUrl;
    }
    setThumbs(next);
  }, [month]);

  useEffect(() => {
    setSheets(null);
    setError(null);
    void load();
  }, [load]);

  // 0040 を流していない DB では、欄ごと出さない
  if (missing) return null;

  async function upload() {
    if (files.length === 0 || picked.length === 0) return;
    setPending(true);
    setError(null);
    const supabase = createClient();
    if (!("storage" in supabase)) {
      setPending(false);
      return;
    }
    const { data: auth } = await supabase.auth.getUser();
    let order = (sheets ?? []).reduce((max, sheet) => Math.max(max, sheet.sort_order), -1);
    let added = 0;
    for (const file of files) {
      try {
        const image = await shrinkImage(file);
        const id = crypto.randomUUID();
        const path = sheetPath(month, id);
        const { error: uploadError } = await supabase.storage
          .from(RESERVATION_SHEET_BUCKET)
          .upload(path, image.blob, { contentType: "image/jpeg", upsert: false });
        if (uploadError) throw new Error(uploadError.message);
        order += 1;
        const { error: insertError } = await supabase.from("reservation_sheets").insert({
          id,
          month,
          sections: picked,
          path,
          sort_order: order,
          width: image.width,
          height: image.height,
          date_from: dateFrom || null,
          date_to: dateTo || null,
          uploaded_by: auth.user?.id ?? null,
        });
        if (insertError) {
          // 表に入らなかった画像は、どこからも見えないので消しておく
          await supabase.storage.from(RESERVATION_SHEET_BUCKET).remove([path]);
          throw new Error(dbErrorMessage("予約表を登録できませんでした", insertError));
        }
        added += 1;
      } catch (e) {
        setError(
          e instanceof Error && e.message.startsWith("予約表")
            ? e.message
            : `「${file.name}」を送れませんでした。画像のファイルか確かめてください。`,
        );
        break;
      }
    }
    setPending(false);
    if (added > 0) {
      showToast(`予約表を${added}枚追加しました`);
      setFiles([]);
      setDateFrom("");
      setDateTo("");
      if (fileInput.current) fileInput.current.value = "";
    }
    await load();
  }

  async function move(sheet: ReservationSheet, direction: -1 | 1) {
    if (!sheets) return;
    const next = moveSheet(sheets, sheet.id, direction);
    const supabase = createClient();
    setPending(true);
    for (const item of next) {
      const before = sheets.find((s) => s.id === item.id);
      if (before?.sort_order === item.sort_order) continue;
      const { error: updateError } = await supabase
        .from("reservation_sheets")
        .update({ sort_order: item.sort_order })
        .eq("id", item.id);
      if (updateError) {
        setError(dbErrorMessage("並び順を変えられませんでした", updateError));
        break;
      }
    }
    setPending(false);
    await load();
  }

  async function remove(sheet: ReservationSheet, index: number) {
    const ok = await confirmAction({
      message: `${monthNumber}月の予約表の${index + 1}枚目を削除しますか?`,
      confirmLabel: "削除",
    });
    if (!ok) return;
    const supabase = createClient();
    setPending(true);
    const { error: deleteError } = await supabase.from("reservation_sheets").delete().eq("id", sheet.id);
    if (deleteError) {
      setError(dbErrorMessage("予約表を削除できませんでした", deleteError));
    } else if ("storage" in supabase) {
      await supabase.storage.from(RESERVATION_SHEET_BUCKET).remove([sheet.path]);
    }
    setPending(false);
    await load();
  }

  const canUpload = files.length > 0 && picked.length > 0 && !datesBackwards && !pending;

  return (
    <section className="mt-6" aria-labelledby="reservation-sheets-title">
      <GroupHeader>
        <span id="reservation-sheets-title">{monthNumber}月の予約表</span>
      </GroupHeader>
      <div className={`${groupClass} space-y-4 p-4`}>
        {sheets === null ? (
          <p className="text-[15px] text-[var(--muted)]">読み込み中</p>
        ) : sheets.length === 0 ? (
          <p className="text-[15px] text-[var(--muted)]">まだありません</p>
        ) : (
          <ol className="space-y-2">
            {sheets.map((sheet, index) => {
              const thumb = thumbs[sheet.path];
              return (
                <li key={sheet.id} className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setViewing(sheet)}
                    aria-label={`${index + 1}枚目を大きく見る`}
                    className="h-16 w-12 shrink-0 overflow-hidden rounded-md bg-[var(--cell)]"
                  >
                    {thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumb} alt="" className="h-full w-full object-cover object-top" />
                    ) : null}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold tabular-nums">{index + 1}枚目</p>
                    <p className="truncate text-[13px] text-[var(--muted)]">
                      {sheet.sections.join("・")}
                      <span className="tabular-nums"> ・ {sheetDateLabel(sheet)}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <IconButton
                      label={`${index + 1}枚目を上へ`}
                      disabled={pending || index === 0}
                      onClick={() => void move(sheet, -1)}
                      d="M12 19V5M6 11l6-6 6 6"
                    />
                    <IconButton
                      label={`${index + 1}枚目を下へ`}
                      disabled={pending || index === sheets.length - 1}
                      onClick={() => void move(sheet, 1)}
                      d="M12 5v14M6 13l6 6 6-6"
                    />
                    <IconButton
                      label={`${index + 1}枚目を削除`}
                      disabled={pending}
                      onClick={() => void remove(sheet, index)}
                      d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"
                      danger
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        <div className="space-y-3 border-t border-[var(--border)] pt-4">
          <label className="block">
            <span className="text-[15px] font-semibold">画像を選ぶ</span>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              disabled={pending}
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              className="mt-2 block w-full text-[14px]"
            />
          </label>
          <fieldset>
            <legend className="text-[15px] font-semibold">写っている所在</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {sections.map(({ section }) => {
                const on = picked.includes(section);
                return (
                  <label
                    key={section}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-[14px] ${
                      on ? "bg-[var(--tint)] text-white" : "bg-[var(--cell)]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={on}
                      onChange={() =>
                        setPicked((now) =>
                          now.includes(section) ? now.filter((s) => s !== section) : [...now, section],
                        )
                      }
                    />
                    {section}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-[15px] font-semibold">写っている日</legend>
            <p className="mt-1 text-[13px] text-[var(--muted)]">
              その日の予定にだけ出します。空けておくと{monthNumber}月のどの日にも出します。
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="写っている最初の日"
                value={dateFrom}
                min={month}
                max={monthEnd}
                disabled={pending}
                onChange={(e) => setDateFrom(e.target.value)}
                className={datePill}
              />
              <span className="text-[15px] text-[var(--muted)]">〜</span>
              <input
                type="date"
                aria-label="写っている最後の日"
                value={dateTo}
                min={dateFrom || month}
                max={monthEnd}
                disabled={pending}
                onChange={(e) => setDateTo(e.target.value)}
                className={datePill}
              />
            </div>
            {datesBackwards ? (
              <p className="mt-1 text-[13px] text-[var(--danger-fg)]">最後の日を最初の日より後にしてください</p>
            ) : null}
          </fieldset>
          <ErrorMessage>{error}</ErrorMessage>
          <button type="button" onClick={() => void upload()} disabled={!canUpload} className={buttonClass}>
            {pending ? "送っています…" : files.length > 1 ? `${files.length}枚を追加` : "追加"}
          </button>
        </div>
      </div>

      {viewing ? (
        <ReservationSheetViewer
          sheets={[viewing]}
          title={sheetViewerTitle(viewing.sections, month)}
          onClose={() => setViewing(null)}
        />
      ) : null}
    </section>
  );
}

const datePill = "rounded-[8px] bg-[var(--fill)] px-2.5 py-1.5 text-[16px] tabular-nums outline-none";

function IconButton({
  label,
  d,
  onClick,
  disabled,
  danger,
}: {
  label: string;
  d: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={`grid h-9 w-9 place-items-center rounded-full bg-[var(--cell)] disabled:opacity-30 ${
        danger ? "text-[var(--danger-fg)]" : "text-[var(--foreground)]"
      }`}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={d} />
      </svg>
    </button>
  );
}

/** 長辺1600pxの JPEG に縮める。小さい画像は大きくしない */
async function shrinkImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const size = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  // 透明な PNG の地が黒くならないよう白で塗っておく
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.85),
  );
  if (!blob) throw new Error("toBlob");
  return { blob, ...size };
}
