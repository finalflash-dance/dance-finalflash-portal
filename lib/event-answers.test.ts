import assert from "node:assert/strict";
import { test } from "node:test";

import { groupEventAnswers, type EventAnswer } from "@/lib/event-answers";

const answer = (username: string, status: EventAnswer["status"]): EventAnswer => ({
  userId: username,
  username,
  status,
});

test("答えごとに 行く → 未定 → 行かない の順でまとめ、いない答えは出さない", () => {
  const groups = groupEventAnswers([
    answer("25BREAKあ", "not_going"),
    answer("25BREAKい", "going"),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.label, g.people.length]),
    [["行く", 1], ["行かない", 1]],
  );
});

test("新しい期が上で、OB も同じ並びに入る", () => {
  const [group] = groupEventAnswers([
    answer("9LOCKおーびー", "going"),
    answer("26HOUSEう", "going"),
    answer("26BREAKあ", "going"),
  ]);
  assert.deepEqual(
    group.people.map((p) => p.username),
    ["26BREAKあ", "26HOUSEう", "9LOCKおーびー"],
  );
});
