import assert from "node:assert/strict";
import { test } from "node:test";

import { genreCheckKey, genreCheckRange, pendingGenreChecks } from "./genre-check";

const TODAY = "2026-12-22";
const deadline = (id: string, due_date: string) => ({ id, title: id, due_date });

test("締切の翌日から2週間だけ聞く", () => {
  assert.deepEqual(genreCheckRange(TODAY), { from: "2026-12-08", to: "2026-12-21" });
  const rows = [
    deadline("today", "2026-12-22"),
    deadline("yesterday", "2026-12-21"),
    deadline("last-day", "2026-12-08"),
    deadline("too-old", "2026-12-07"),
    deadline("future", "2027-01-10"),
  ];
  assert.deepEqual(
    pendingGenreChecks(rows, [], TODAY).map((d) => d.id),
    ["yesterday", "last-day"],
  );
});

test("答えた締切では聞かない。締切の日を変えたらもう一度聞く", () => {
  const answered = [genreCheckKey(deadline("a", "2026-12-15"))];
  assert.equal(pendingGenreChecks([deadline("a", "2026-12-15")], answered, TODAY).length, 0);
  assert.equal(pendingGenreChecks([deadline("a", "2026-12-20")], answered, TODAY).length, 1);
});
