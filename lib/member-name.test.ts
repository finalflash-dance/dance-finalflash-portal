import assert from "node:assert/strict";
import { test } from "node:test";

import { memberCodeLabel, memberInitial, splitMemberName } from "./member-name";

test("表示名を期・ジャンル・名前に分ける", () => {
  assert.deepEqual(splitMemberName("26HIPHOPたろう"), { generation: 26, genre: "HIPHOP", name: "たろう" });
  assert.equal(memberCodeLabel(splitMemberName("28LOCKはなこ")), "28期 LOCK");
  assert.equal(memberInitial("29HOUSEけんと"), "け");
});

test("形に合わない名前はそのまま", () => {
  assert.deepEqual(splitMemberName("haru"), { generation: null, genre: null, name: "haru" });
  assert.equal(memberCodeLabel(splitMemberName("haru")), "");
  assert.equal(memberInitial("haru"), "h");
});
