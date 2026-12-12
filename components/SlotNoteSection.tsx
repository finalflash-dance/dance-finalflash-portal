"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useRole } from "@/lib/role";
import {
  SLOT_NOTE_MAX,
  canEditSlotNote,
  formatNoteEditor,
  loadSlotNote,
  saveSlotNote,
  type SlotNote,
} from "@/lib/slot-note";
import { createClient } from "@/lib/supabase/client";
import { showToast } from "@/lib/toast";

/**
 * 公式練のコマのメモ (SPEC.md §6.4.2 / v1.52)
 *
 * 現役なら誰でも書ける。最後に書いた人と時刻を下に出す。
 * まとめた部屋のコマ (slotIds) には同じメモを入れる。
 */
export function SlotNoteSection({ slotIds }: { slotIds: string[] }) {
  const router = useRouter();
  const role = useRole();
  const editable = canEditSlotNote(role);
  const [note, setNote] = useState<SlotNote | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const key = slotIds.join(",");

  useEffect(() => {
    let alive = true;
    void loadSlotNote(createClient(), key ? key.split(",") : []).then((result) => {
      if (!alive) return;
      setNote(result.note);
      setError(result.error);
    });
    return () => {
      alive = false;
    };
  }, [key]);

  async function save() {
    setPending(true);
    const result = await saveSlotNote(createClient(), slotIds, draft, role);
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setError(null);
    setEditing(false);
    const reloaded = await loadSlotNote(createClient(), slotIds);
    setNote(reloaded.note);
    showToast(draft.trim() ? "メモを保存しました" : "メモを消しました");
    router.refresh();
  }

  if (note === undefined) {
    return <div aria-busy="true" className="h-10 animate-pulse rounded-xl bg-[var(--fill)]" />;
  }

  const editorLabel = note ? formatNoteEditor(note.editor, note.updatedAt) : null;

  if (editing) {
    return (
      <section aria-label="メモ" className="space-y-2 rounded-2xl bg-[var(--cell)] p-3">
        <textarea
          aria-label="メモ"
          value={draft}
          autoFocus
          rows={4}
          maxLength={SLOT_NOTE_MAX}
          disabled={pending}
          placeholder="持ち物・集合場所・やること"
          onChange={(e) => setDraft(e.target.value)}
          className="block w-full resize-y rounded-xl bg-[var(--background)] px-3 py-2 text-[15px] outline-none ring-1 ring-[var(--separator)] focus:ring-2 focus:ring-[var(--tint)]"
        />
        <div className="flex items-center gap-2">
          <span className="text-[12px] tabular-nums text-[var(--muted)]">
            {draft.length}/{SLOT_NOTE_MAX}
          </span>
          <span className="ml-auto" />
          <button
            type="button"
            disabled={pending}
            onClick={() => setEditing(false)}
            className="h-9 rounded-full px-3 text-[14px] text-[var(--muted)]"
          >
            やめる
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => void save()}
            className="h-9 rounded-full bg-[var(--primary)] px-4 text-[14px] font-semibold text-[var(--primary-fg)] disabled:opacity-50"
          >
            {pending ? "保存中…" : "保存"}
          </button>
        </div>
        {error ? (
          <p role="alert" className="text-[13px] text-[var(--danger-fg)]">
            {error}
          </p>
        ) : null}
      </section>
    );
  }

  if (!note) {
    if (!editable) return null;
    return (
      <button
        type="button"
        onClick={() => {
          setDraft("");
          setEditing(true);
        }}
        className="h-10 w-full rounded-xl border border-dashed border-[var(--separator)] text-[14px] text-[var(--muted)]"
      >
        + メモを追加
      </button>
    );
  }

  return (
    <section aria-label="メモ" className="rounded-xl bg-[var(--fill)] px-3 py-2">
      <p className="whitespace-pre-wrap break-words text-[14px]">{note.note}</p>
      <div className="mt-1 flex items-center gap-2 text-[12px] text-[var(--muted)]">
        {editorLabel ? <span aria-label={`最後に書いた人 ${editorLabel}`}>✎ {editorLabel}</span> : null}
        {editable ? (
          <button
            type="button"
            onClick={() => {
              setDraft(note.note);
              setEditing(true);
            }}
            className="ml-auto h-7 rounded-full px-2 font-semibold text-[var(--tint)]"
          >
            編集
          </button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-[13px] text-[var(--danger-fg)]">
          {error}
        </p>
      ) : null}
    </section>
  );
}
