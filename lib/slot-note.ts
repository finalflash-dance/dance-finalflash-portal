import type { SupabaseClient } from "@supabase/supabase-js";

import { isMissingRelation } from "@/lib/schema-errors";
import type { Role } from "@/lib/types";

/**
 * 練習コマのメモ (SPEC.md §6.4.2 / v1.52)
 *
 * 現役なら誰でも書ける。最後に書いた人と時刻を一緒に出す。
 * 同じ練習でまとめた部屋のコマには同じメモを入れる。
 */

export const SLOT_NOTE_MAX = 1000;

export interface SlotNoteRow {
  id: string;
  note: string | null;
  note_updated_at?: string | null;
  editor?: { username: string } | null;
}

export interface SlotNote {
  note: string;
  editor: string | null;
  updatedAt: string | null;
}

/** 部屋ごとのメモを1つにまとめる。いちばん新しく書かれたものを使う */
export function mergeSlotNotes(rows: SlotNoteRow[]): SlotNote | null {
  const written = rows.filter((row) => row.note?.trim());
  if (written.length === 0) return null;
  const latest = [...written].sort((a, b) =>
    (b.note_updated_at ?? "").localeCompare(a.note_updated_at ?? ""),
  )[0];
  return {
    note: latest.note!.trim(),
    editor: latest.editor?.username ?? null,
    updatedAt: latest.note_updated_at ?? null,
  };
}

/** 「名前・12/9 21:05」の形。名前も時刻も無ければ null */
export function formatNoteEditor(
  editor: string | null,
  updatedAt: string | null,
  timeZone = "Asia/Tokyo",
): string | null {
  const parts: string[] = [];
  if (editor) parts.push(editor);
  if (updatedAt) {
    const date = new Date(updatedAt);
    if (!Number.isNaN(date.getTime())) {
      const fmt = new Intl.DateTimeFormat("ja-JP", {
        timeZone,
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
      const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
      parts.push(`${p.month}/${p.day} ${p.hour}:${p.minute}`);
    }
  }
  return parts.length > 0 ? parts.join("・") : null;
}

/** メモを書けるロールか。現役 (部員・折衝・3役) だけ */
export function canEditSlotNote(role: Role | null): boolean {
  return role === "member" || role === "coordinator" || role === "admin";
}

/** メモと書いた人を読む。0032 の列が無い DB ではメモだけ読む */
export async function loadSlotNote(
  supabase: SupabaseClient,
  slotIds: string[],
): Promise<{ note: SlotNote | null; error: string | null }> {
  if (slotIds.length === 0) return { note: null, error: null };
  const full = await supabase
    .from("slots")
    .select("id, note, note_updated_at, editor:profiles!slots_note_updated_by_fkey(username)")
    .in("id", slotIds);
  if (!full.error) {
    return { note: mergeSlotNotes((full.data ?? []) as unknown as SlotNoteRow[]), error: null };
  }
  if (!isMissingRelation(full.error)) return { note: null, error: full.error.message };
  const basic = await supabase.from("slots").select("id, note").in("id", slotIds);
  if (basic.error) return { note: null, error: basic.error.message };
  return { note: mergeSlotNotes((basic.data ?? []) as SlotNoteRow[]), error: null };
}

/**
 * メモを保存する。0032 の関数を使う。
 * 関数が無い DB では、折衝・3役だけ今までどおり slots を直接書き換える
 */
export async function saveSlotNote(
  supabase: SupabaseClient,
  slotIds: string[],
  note: string,
  role: Role | null,
): Promise<{ error: string | null }> {
  const trimmed = note.trim();
  if (trimmed.length > SLOT_NOTE_MAX) {
    return { error: `メモは${SLOT_NOTE_MAX}文字までです。` };
  }
  const { error } = await supabase.rpc("update_slot_note", {
    p_slot_ids: slotIds,
    p_note: trimmed,
  });
  if (!error) return { error: null };
  if (!isMissingRelation(error)) return { error: error.message };
  if (role !== "coordinator" && role !== "admin") {
    return { error: "メモの保存はまだ準備中です。" };
  }
  const fallback = await supabase
    .from("slots")
    .update({ note: trimmed || null })
    .in("id", slotIds);
  return { error: fallback.error?.message ?? null };
}
