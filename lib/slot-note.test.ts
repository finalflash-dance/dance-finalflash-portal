import assert from "node:assert/strict";
import { test } from "node:test";

import { canEditSlotNote, formatNoteEditor, mergeSlotNotes } from "./slot-note";

test("部屋ごとのメモは、いちばん新しく書かれたものを使う", () => {
  assert.deepEqual(
    mergeSlotNotes([
      { id: "a", note: "古い", note_updated_at: "2026-12-01T10:00:00Z", editor: { username: "aki" } },
      { id: "b", note: " 新しい ", note_updated_at: "2026-12-02T10:00:00Z", editor: { username: "yui" } },
      { id: "c", note: null, note_updated_at: null },
    ]),
    { note: "新しい", editor: "yui", updatedAt: "2026-12-02T10:00:00Z" },
  );
});

test("メモが無ければ null", () => {
  assert.equal(mergeSlotNotes([{ id: "a", note: "  " }, { id: "b", note: null }]), null);
});

test("0032 より前の DB では書いた人と時刻が無い", () => {
  assert.deepEqual(mergeSlotNotes([{ id: "a", note: "持ち物: 水" }]), {
    note: "持ち物: 水",
    editor: null,
    updatedAt: null,
  });
});

test("書いた人は名前・日付 時刻の形", () => {
  assert.equal(formatNoteEditor("yui", "2026-12-09T12:05:00Z"), "yui・12/9 21:05");
  assert.equal(formatNoteEditor(null, null), null);
  assert.equal(formatNoteEditor("yui", null), "yui");
});

test("メモを書けるのは現役だけ", () => {
  assert.equal(canEditSlotNote("member"), true);
  assert.equal(canEditSlotNote("coordinator"), true);
  assert.equal(canEditSlotNote("admin"), true);
  assert.equal(canEditSlotNote("ob"), false);
  assert.equal(canEditSlotNote("viewer"), false);
  assert.equal(canEditSlotNote(null), false);
});
