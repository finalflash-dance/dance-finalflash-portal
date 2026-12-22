"use client";

import { useState } from "react";

import { GroupHeader, groupClass } from "@/components/ui";
import { isSpanReady, sheetDateLabel, type SheetSpan } from "@/lib/reservation-sheets";
import { endOfMonth } from "@/lib/time";
import type { DateString } from "@/lib/types";

import { IconButton } from "./ReservationSheetsSection";
import { SectionChips, datePillClass } from "./SheetFields";

/**
 * CSV と一緒に入れる予約表の画像 (SPEC.md §6.2 Step1-5 / §6.11 / v1.85)
 *
 * AI に渡したスクショを同じ順で選ぶと、CSV の image 列 (何枚目か) から
 * 写っている所在と日を埋める。AI は番号を間違えることがあるので、
 * 確定する前に1枚ずつ見て直せるようにする。
 */

export interface SheetImage {
  key: number;
  file: File;
  /** 端末の中の画像を見せるための blob: の URL */
  url: string;
  /** 手で直した内容。null のあいだは CSV から埋めたものを使う */
  edited: SheetSpan[] | null;
}

/** その画像を登録する内容。CSV から分からなければ、所在が空の欄を1つ出す */
export function spansOf(
  image: SheetImage,
  index: number,
  fromCsv: ReadonlyMap<number, SheetSpan[]>,
  month: DateString,
): SheetSpan[] {
  return (
    image.edited ??
    fromCsv.get(index + 1) ?? [{ month, sections: [], dateFrom: "", dateTo: "" }]
  );
}

export function ImportSheets({
  images,
  fromCsv,
  month,
  missingDates,
  disabled,
  onAdd,
  onChange,
}: {
  images: SheetImage[];
  fromCsv: ReadonlyMap<number, SheetSpan[]>;
  month: DateString;
  /** 選んだ画像のどれにも写っていない予約の日 */
  missingDates: DateString[];
  disabled: boolean;
  onAdd: (files: File[]) => void;
  onChange: (next: SheetImage[]) => void;
}) {
  const [openKey, setOpenKey] = useState<number | null>(null);

  function move(index: number, direction: -1 | 1) {
    const next = [...images];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    onChange(next);
  }

  return (
    <section aria-labelledby="import-sheets-title">
      <GroupHeader>
        <span id="import-sheets-title">予約表の画像</span>
      </GroupHeader>
      <div className={`${groupClass} space-y-4 p-4`}>
        <label className="block">
          <span className="text-[15px] font-semibold">AI に渡したスクショを同じ順で選ぶ</span>
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={disabled}
            onChange={(e) => {
              onAdd(Array.from(e.target.files ?? []));
              // 同じ画像を選び直しても change が発火するようにする
              e.target.value = "";
            }}
            className="mt-2 block w-full text-[14px]"
          />
        </label>

        {images.length > 0 ? (
          <ol className="space-y-3">
            {images.map((image, index) => {
              const spans = spansOf(image, index, fromCsv, month);
              const ready = spans.every(isSpanReady);
              const open = openKey === image.key || !ready;
              return (
                <li key={image.key}>
                  <div className="flex items-center gap-3">
                    <a
                      href={image.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`${index + 1}枚目を大きく見る`}
                      className="h-16 w-12 shrink-0 overflow-hidden rounded-md bg-[var(--fill)]"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={image.url} alt="" className="h-full w-full object-cover object-top" />
                    </a>
                    <button
                      type="button"
                      aria-expanded={open}
                      disabled={disabled}
                      onClick={() => setOpenKey(openKey === image.key ? null : image.key)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block text-[15px] font-semibold tabular-nums">{index + 1}枚目</span>
                      {ready ? (
                        spans.map((span) => (
                          <span
                            key={span.month}
                            className="block truncate text-[13px] text-[var(--muted)] tabular-nums"
                          >
                            {span.sections.join("・")} ・{" "}
                            {sheetDateLabel({
                              date_from: (span.dateFrom || null) as DateString | null,
                              date_to: (span.dateTo || null) as DateString | null,
                            })}
                          </span>
                        ))
                      ) : (
                        <span className="block text-[13px] text-[var(--danger-fg)]">所在と日を確かめてください</span>
                      )}
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <IconButton
                        label={`${index + 1}枚目を上へ`}
                        disabled={disabled || index === 0}
                        onClick={() => move(index, -1)}
                        d="M12 19V5M6 11l6-6 6 6"
                      />
                      <IconButton
                        label={`${index + 1}枚目を下へ`}
                        disabled={disabled || index === images.length - 1}
                        onClick={() => move(index, 1)}
                        d="M12 5v14M6 13l6 6 6-6"
                      />
                      <IconButton
                        label={`${index + 1}枚目を外す`}
                        disabled={disabled}
                        onClick={() => onChange(images.filter((i) => i.key !== image.key))}
                        d="M6 6l12 12M18 6L6 18"
                      />
                    </div>
                  </div>
                  {open
                    ? spans.map((span, spanIndex) => (
                        <SpanEditor
                          key={span.month}
                          span={span}
                          disabled={disabled}
                          onChange={(patch) =>
                            onChange(
                              images.map((i) =>
                                i.key === image.key
                                  ? {
                                      ...i,
                                      edited: spans.map((s, n) =>
                                        n === spanIndex ? { ...s, ...patch } : s,
                                      ),
                                    }
                                  : i,
                              ),
                            )
                          }
                        />
                      ))
                    : null}
                </li>
              );
            })}
          </ol>
        ) : null}

        {images.length > 0 && missingDates.length > 0 ? (
          <p className="text-[13px] text-[var(--danger-fg)] tabular-nums">
            予約表の無い日: {missingDates.map(shortDate).join("・")}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function SpanEditor({
  span,
  disabled,
  onChange,
}: {
  span: SheetSpan;
  disabled: boolean;
  onChange: (patch: Partial<SheetSpan>) => void;
}) {
  const monthNumber = Number(span.month.slice(5, 7));
  return (
    <fieldset className="mt-2 pl-15">
      <legend className="sr-only">{monthNumber}月に写っている所在と日</legend>
      <SectionChips
        picked={span.sections}
        disabled={disabled}
        onChange={(sections) => onChange({ sections })}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          type="date"
          aria-label="写っている最初の日"
          value={span.dateFrom}
          min={span.month}
          max={endOfMonth(span.month)}
          disabled={disabled}
          onChange={(e) => onChange({ dateFrom: e.target.value })}
          className={datePillClass}
        />
        <span className="text-[15px] text-[var(--muted)]">〜</span>
        <input
          type="date"
          aria-label="写っている最後の日"
          value={span.dateTo}
          min={span.dateFrom || span.month}
          max={endOfMonth(span.month)}
          disabled={disabled}
          onChange={(e) => onChange({ dateTo: e.target.value })}
          className={datePillClass}
        />
      </div>
    </fieldset>
  );
}

function shortDate(date: DateString): string {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
}
