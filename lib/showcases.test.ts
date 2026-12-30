import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canEditShowcasePractice,
  isGenreLead,
  studioGenres,
  withChoreographers,
  type Showcase,
  type ShowcaseViewer,
} from "@/lib/showcases";
import type { Role } from "@/lib/types";

const viewer = (userId: string, role: Role | null, leadGenreIds: number[] = []): ShowcaseViewer => ({
  userId,
  role,
  leadGenreIds,
});

const showcase: Showcase = {
  id: "s1",
  genreId: 1,
  name: "追いコン BREAK",
  performanceDate: "2027-03-10",
  choreographers: [{ userId: "choreo", username: "23POPはなこ" }],
};

test("部門長は自分のジャンルだけ、3役は全部のジャンルで部門長と同じことができる", () => {
  assert.equal(isGenreLead(viewer("a", "member", [1]), 1), true);
  assert.equal(isGenreLead(viewer("a", "member", [1]), 2), false);
  assert.equal(isGenreLead(viewer("a", "coordinator"), 1), false);
  assert.equal(isGenreLead(viewer("a", "admin"), 9), true);
  // 印が残っていても、OB と閲覧のみは扱えない
  assert.equal(isGenreLead(viewer("a", "ob", [1]), 1), false);
  assert.equal(isGenreLead(viewer("a", "viewer", [1]), 1), false);
});

test("コレオが枠の練習を直せるのは本番の日まで", () => {
  const choreo = viewer("choreo", "member");
  assert.equal(canEditShowcasePractice(choreo, showcase, "2027-03-10"), true);
  assert.equal(canEditShowcasePractice(choreo, showcase, "2027-03-11"), false);
  assert.equal(canEditShowcasePractice(viewer("other", "member"), showcase, "2027-03-01"), false);
  assert.equal(canEditShowcasePractice(viewer("choreo", "viewer"), showcase, "2027-03-01"), false);
  // 部門長は本番のあとも直せる
  assert.equal(canEditShowcasePractice(viewer("lead", "member", [1]), showcase, "2027-03-11"), true);
});

test("ほかのジャンルのコレオ・部門長には、そのジャンルの欄も出す", () => {
  assert.deepEqual(studioGenres([3, 5], viewer("choreo", "member"), [showcase]), [
    { id: 3, member: true },
    { id: 5, member: true },
    { id: 1, member: false },
  ]);
  // 自分のジャンルなら重ねない
  assert.deepEqual(studioGenres([1], viewer("choreo", "member", [1]), [showcase]), [
    { id: 1, member: true },
  ]);
  assert.deepEqual(studioGenres([3], viewer("other", "member"), [showcase]), [
    { id: 3, member: true },
  ]);
});

test("参加者にコレオを足しても、同じ人は1回だけ", () => {
  const people = [{ userId: "a", username: "23BREAKa" }];
  assert.deepEqual(
    withChoreographers(people, [
      { userId: "a", username: "23BREAKa" },
      { userId: "choreo", username: "23POPはなこ" },
    ]).map((p) => p.userId),
    ["a", "choreo"],
  );
});
