import assert from "node:assert/strict";
import { test } from "node:test";

import { changedFields, type ProfileFields } from "@/lib/profile-patch";

const before: ProfileFields = {
  displayName: "たろう",
  generation: 25,
  mainGenreId: 1,
  role: "member",
  isOrganizer: true,
};

test("名前だけ直したら、権限は送らない", () => {
  assert.deepEqual(changedFields(before, { ...before, displayName: "じろう" }), { displayName: "じろう" });
  assert.deepEqual(changedFields(before, { ...before }), {});
});

test("オーガナイザーは、付け外ししたときだけ送る", () => {
  assert.deepEqual(changedFields(before, { ...before, isOrganizer: false }), { isOrganizer: false });
  // OB にするときは欄が無い。DB が外すので送らない
  assert.deepEqual(changedFields(before, { ...before, role: "ob", isOrganizer: undefined }), { role: "ob" });
  // 0043 の列が無い DB
  const old = { ...before, isOrganizer: undefined };
  assert.deepEqual(changedFields(old, { ...old }), {});
});
