import assert from "node:assert/strict";
import { test } from "node:test";

import { audienceOn, loadGenreAudience, loadGenreRoster } from "@/lib/genre-audience";

const BREAK = 1;

/** 表ごとに決めた答えを返すだけの代わり。何回聞かれたかも数える */
function fakeClient(answers: Record<string, { data: unknown; error: unknown }>) {
  const asked: string[] = [];
  const client = {
    from(table: string) {
      asked.push(table);
      const query = {
        select: () => query,
        eq: () => query,
        lte: () => query,
        not: () => query,
        or: () => query,
        then: (resolve: (value: unknown) => void) => resolve(answers[table]),
      };
      return query;
    },
  };
  return { client, asked };
}

const profiles = {
  data: [
    { user_id: "main", username: "26BREAKあおい", generation: 26, main_genre_id: BREAK },
    { user_id: "sub", username: "25HIPHOPはると", generation: 25, main_genre_id: 2 },
  ],
  error: null,
};

test("2・3ジャンの期間を読めなければ、抜けた名簿でなくエラーを返す", async () => {
  const { client, asked } = fakeClient({
    user_subgenre_periods: { data: null, error: { code: "57014", message: "timeout" } },
    profiles,
  });
  const result = await loadGenreAudience(client, BREAK, null, "2027-01-06");
  assert.deepEqual(result.people, []);
  assert.ok(result.error);
  assert.deepEqual(asked, ["user_subgenre_periods"]);
});

test("期間の表が無い DB では、今の2・3ジャンで見る", async () => {
  const { client } = fakeClient({
    user_subgenre_periods: { data: null, error: { code: "42P01", message: "missing" } },
    user_subgenres: { data: [{ user_id: "sub" }], error: null },
    profiles,
  });
  const result = await loadGenreAudience(client, BREAK, null, "2027-01-06");
  assert.equal(result.error, undefined);
  assert.deepEqual(result.people.map((p) => p.userId), ["main", "sub"]);
});

test("代わりの表も読めなければエラー", async () => {
  const { client } = fakeClient({
    user_subgenre_periods: { data: null, error: { code: "42P01", message: "missing" } },
    user_subgenres: { data: null, error: { code: "57014", message: "timeout" } },
    profiles,
  });
  assert.ok((await loadGenreAudience(client, BREAK, null, "2027-01-06")).error);
});

test("まとめて読んだ名簿から、その日の2・3ジャンと対象期で取り出す", async () => {
  const { client, asked } = fakeClient({
    user_subgenre_periods: {
      data: [
        { user_id: "sub", from_date: "2027-01-10", to_date: "2027-01-20" },
        { user_id: "sub", from_date: "2027-02-01", to_date: null },
      ],
      error: null,
    },
    profiles,
  });
  const { roster } = await loadGenreRoster(client, BREAK, "2027-01-01", "2027-03-10");
  const on = (date: string, generations: number[] | null = null) =>
    audienceOn(roster, generations, date).map((p) => p.userId);

  assert.deepEqual(on("2027-01-09"), ["main"]);
  assert.deepEqual(on("2027-01-10"), ["main", "sub"]);
  assert.deepEqual(on("2027-01-20"), ["main", "sub"]);
  assert.deepEqual(on("2027-01-21"), ["main"]);
  assert.deepEqual(on("2027-02-01"), ["main", "sub"]);
  assert.deepEqual(on("2027-02-01", [25]), ["sub"]);
  assert.deepEqual(asked, ["user_subgenre_periods", "profiles"]);
});
