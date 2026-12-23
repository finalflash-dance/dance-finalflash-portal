import assert from "node:assert/strict";
import { test } from "node:test";

import { vacatePractice } from "@/lib/vacate";

/** コマの表の代わり。vacate は DB と同じく、公式練のままのコマだけを変える */
function practice(ids: string[]) {
  const status = new Map(ids.map((id) => [id, "genre"]));
  let attendances = 3;
  return {
    status,
    attendances: () => attendances,
    steps: (over: { attendanceError?: string; restoreError?: string } = {}) => ({
      vacate: async () => {
        const changed = ids.filter((id) => status.get(id) === "genre");
        for (const id of changed) status.set(id, "open");
        return { ids: changed };
      },
      removeAttendances: async () => {
        if (over.attendanceError) return { count: 0, error: over.attendanceError };
        const count = attendances;
        attendances = 0;
        return { count };
      },
      restore: async (vacated: string[]) => {
        if (over.restoreError) return { error: over.restoreError };
        for (const id of vacated) status.set(id, "genre");
        return {};
      },
    }),
  };
}

test("2人が同時に空きにしても、進むのは1人だけ", async () => {
  const p = practice(["a", "b"]);
  const results = await Promise.all([vacatePractice(2, p.steps()), vacatePractice(2, p.steps())]);
  assert.deepEqual(results.map((r) => r.kind).sort(), ["conflict", "done"]);
  assert.deepEqual([...p.status.values()], ["open", "open"]);
});

test("出欠を消せなければ公式練に戻り、もう一度押せる", async () => {
  const p = practice(["a"]);
  const failed = await vacatePractice(1, p.steps({ attendanceError: "timeout" }));
  assert.equal(failed.kind, "failed");
  assert.equal(p.status.get("a"), "genre");
  assert.equal(p.attendances(), 3);
  assert.deepEqual(await vacatePractice(1, p.steps()), { kind: "done", removed: 3 });
});

test("出欠を消せず、公式練にも戻せなければ、空きになったことを伝える", async () => {
  const p = practice(["a"]);
  const result = await vacatePractice(1, p.steps({ attendanceError: "timeout", restoreError: "timeout" }));
  assert.deepEqual(result, { kind: "done", removed: 0, attendanceError: "timeout" });
  assert.equal(p.status.get("a"), "open");
});

test("まとめた部屋の一部を先に動かされていたら、残りも空きにしない", async () => {
  const p = practice(["a", "b"]);
  p.status.set("b", "open");
  assert.deepEqual(await vacatePractice(2, p.steps()), { kind: "conflict" });
  assert.equal(p.status.get("a"), "genre");
});
