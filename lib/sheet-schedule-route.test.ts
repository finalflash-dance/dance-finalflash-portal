/**
 * GET /api/sheet/schedule を、DB への通信だけを差し替えて通しで確かめる (SPEC §8.18)
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";

const KEY = "test-key-0123456789abcdefghijklmnop";
const realFetch = globalThis.fetch;
const realError = console.error;

let GET: (request: Request) => Promise<Response>;
/** 表ごとの行。無い表は0件 */
let tables: Record<string, unknown[]> = {};
/** この表の読み出しだけ失敗させる */
let broken: string | null = null;
let asked: string[] = [];

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.com";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
  process.env.SHEET_API_KEY = KEY;

  // server-only は Next.js の外で読むと必ず throw するので、中身の無いものに置き換える
  const require = createRequire(import.meta.url);
  const path = require.resolve("server-only");
  require.cache[path] = { id: path, filename: path, loaded: true, exports: {} } as NodeJS.Module;

  globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.host, "db.example.com");
    const table = url.pathname.split("/").at(-1)!;
    asked.push(table);
    return table === broken
      ? Response.json({ code: "57014", message: "timeout" }, { status: 500 })
      : Response.json(tables[table] ?? []);
  };
  console.error = () => {};
  ({ GET } = await import("@/app/api/sheet/schedule/route"));
});

after(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
});

beforeEach(() => {
  asked = [];
  broken = null;
  tables = {
    slots: ["2027-01-06", "2027-01-07", "2027-01-21"].map((date, i) => ({
      id: `s${i}`,
      date,
      start_time: "19:15:00",
      end_time: "20:25:00",
      target_generations: [25, 26],
      rooms: { name: "練習室1", sort_order: 1 },
    })),
    circle_events: [
      {
        id: "e1",
        title: "追いコン",
        date: "2027-03-10",
        end_date: "2027-03-10",
        start_time: null,
        end_time: null,
        place: "",
      },
    ],
    user_subgenre_periods: [{ user_id: "sub", from_date: "2027-01-07", to_date: null }],
    profiles: [
      { user_id: "main", username: "26BREAKあおい", generation: 26, main_genre_id: 1 },
      { user_id: "sub", username: "25HIPHOPはると", generation: 25, main_genre_id: 2 },
    ],
    attendances: [{ user_id: "main", status: "absent", time_value: null, slot_id: "s0" }],
  };
});

const get = (query: string, authorization: string | null = `Bearer ${KEY}`) =>
  GET(
    new Request(`https://example.com/api/sheet/schedule?${query}`, {
      headers: authorization === null ? {} : { authorization },
    }),
  );
const PERIOD = "genre=BREAK&from=2027-01-01&to=2027-03-10";

test("鍵が無い・違うときは404で、DBを読まない", async () => {
  for (const authorization of [null, "Bearer wrong"]) {
    const response = await get(PERIOD, authorization);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.deepEqual(asked, []);
});

test("期間は両端を入れて186日まで", async () => {
  tables = {};
  assert.equal((await get("genre=BREAK&from=2027-01-01&to=2027-07-05")).status, 200);
  assert.equal((await get("genre=BREAK&from=2027-01-01&to=2027-07-06")).status, 400);
});

test("ジャンルや日付が正しくなければ400", async () => {
  for (const query of [
    "",
    "genre=NOPE&from=2027-01-01&to=2027-01-02",
    "genre=BREAK&from=2027-02-29&to=2027-03-10",
    "genre=BREAK&from=2027-01-02&to=2027-01-01",
  ]) {
    assert.equal((await get(query)).status, 400, query);
  }
  assert.deepEqual(asked, []);
});

test("練習の日ごとの参加者と出欠を返す", async () => {
  const response = await get(PERIOD);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { practices } = (await response.json()) as {
    practices: { date: string; people: { name: string; status: string }[] }[];
  };
  assert.deepEqual(
    practices.map((p) => [p.date, ...p.people.map((x) => `${x.name}:${x.status}`).sort()]),
    [
      // はると が BREAK を持つのは1/7から
      ["2027-01-06", "あおい:absent"],
      ["2027-01-07", "あおい:present", "はると:present"],
      ["2027-01-21", "あおい:present", "はると:present"],
      ["2027-03-10", "あおい:unanswered", "はると:unanswered"],
    ],
  );
});

test("練習の数が増えても、名簿を読むのは1回だけ", async () => {
  await get(PERIOD);
  assert.equal(asked.filter((table) => table === "profiles").length, 1);
  assert.equal(asked.filter((table) => table === "user_subgenre_periods").length, 1);
});

test("どの表が読めなくても、途中までを返さず503", async () => {
  for (const table of [
    "slots",
    "genre_practices",
    "claims",
    "circle_events",
    "attendances",
    "circle_event_answers",
    "user_subgenre_periods",
    "profiles",
  ]) {
    broken = table;
    const response = await get(PERIOD);
    assert.equal(response.status, 503, table);
    assert.equal("practices" in ((await response.json()) as object), false, table);
  }
});
