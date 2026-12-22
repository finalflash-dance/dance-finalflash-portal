import { dbErrorMessage } from "@/lib/error-message";
import {
  RESERVATION_SHEET_BUCKET,
  fitWithin,
  sheetPath,
  type SheetSpan,
} from "@/lib/reservation-sheets";
import { createClient } from "@/lib/supabase/client";

/**
 * 予約表の画像を1枚送り、その月の並びの最後に足す (SPEC.md §6.11 / v1.70・v1.85)
 *
 * 月をまたぐ画像は、月ごとに1枚ずつ置く。うまくいけば null、だめなら画面に出す文を返す。
 */
export async function uploadSheet(
  file: File,
  spans: readonly SheetSpan[],
): Promise<string | null> {
  const failed = `「${file.name}」を送れませんでした。画像のファイルか確かめてください。`;
  const supabase = createClient();
  if (!("storage" in supabase)) return failed;
  try {
    const image = await shrinkImage(file);
    const { data: auth } = await supabase.auth.getUser();
    for (const span of spans) {
      const { data: last, error: orderError } = await supabase
        .from("reservation_sheets")
        .select("sort_order")
        .eq("month", span.month)
        .order("sort_order", { ascending: false })
        .limit(1);
      if (orderError) return dbErrorMessage("予約表を登録できませんでした", orderError);

      const id = crypto.randomUUID();
      const path = sheetPath(span.month, id);
      const { error: uploadError } = await supabase.storage
        .from(RESERVATION_SHEET_BUCKET)
        .upload(path, image.blob, { contentType: "image/jpeg", upsert: false });
      if (uploadError) return failed;

      const { error: insertError } = await supabase.from("reservation_sheets").insert({
        id,
        month: span.month,
        sections: span.sections,
        path,
        sort_order: (last?.[0]?.sort_order ?? -1) + 1,
        width: image.width,
        height: image.height,
        date_from: span.dateFrom || null,
        date_to: span.dateTo || null,
        uploaded_by: auth.user?.id ?? null,
      });
      if (insertError) {
        // 表に入らなかった画像は、どこからも見えないので消しておく
        await supabase.storage.from(RESERVATION_SHEET_BUCKET).remove([path]);
        return dbErrorMessage("予約表を登録できませんでした", insertError);
      }
    }
    return null;
  } catch {
    return failed;
  }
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
