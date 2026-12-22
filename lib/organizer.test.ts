import assert from "node:assert/strict";
import { test } from "node:test";

import { canClaimForEvent, canOrganize, roleLabel } from "@/lib/constants";
import type { Role } from "@/lib/types";

const person = (role: Role, is_organizer?: boolean) => ({ role, is_organizer });

test("イベントと締切を扱えるのは、折衝・3役・オーガナイザー", () => {
  assert.equal(canOrganize(person("member", false)), false);
  assert.equal(canOrganize(person("member", true)), true);
  assert.equal(canOrganize(person("coordinator", false)), true);
  assert.equal(canOrganize(person("admin", false)), true);
  // 印が残っていても、OB と閲覧のみは扱えない
  assert.equal(canOrganize(person("ob", true)), false);
  assert.equal(canOrganize(person("viewer", true)), false);
});

test("0043 の列が無い DB では、イベントは今までどおりで、バトル・セッション会の申請は誰にも出さない", () => {
  assert.equal(canOrganize(person("coordinator")), true);
  assert.equal(canClaimForEvent(person("admin")), false);
  assert.equal(canClaimForEvent(person("admin", false)), true);
  assert.equal(canClaimForEvent(person("member", false)), false);
});

test("兼ねている人は両方の名前を出す", () => {
  assert.equal(roleLabel(person("member", true)), "オーガナイザー");
  assert.equal(roleLabel(person("coordinator", true)), "折衝・オーガナイザー");
  assert.equal(roleLabel(person("coordinator", false)), "折衝");
});
