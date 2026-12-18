import assert from "node:assert/strict";
import { test } from "node:test";

import { createVelocityTracker, springAt } from "./spring";

test("ばねは離した瞬間の位置と速さから始まる", () => {
  const start = springAt(0, 120, 0, -900, { response: 0.36, damping: 1 });
  assert.equal(start.value, 120);
  assert.ok(Math.abs(start.velocity - -900) < 1e-9);
  const under = springAt(0, 50, 300, 400, { response: 0.4, damping: 0.8 });
  assert.equal(under.value, 50);
  assert.ok(Math.abs(under.velocity - 400) < 1e-9);
});

test("速さは位置の変化と合っている", () => {
  for (const damping of [1, 0.8]) {
    const options = { response: 0.4, damping };
    const t = 0.1;
    const dt = 1e-5;
    const a = springAt(t, 0, 200, 1500, options);
    const b = springAt(t + dt, 0, 200, 1500, options);
    assert.ok(Math.abs((b.value - a.value) / dt - a.velocity) < 0.5);
  }
});

test("臨界減衰は勢いが無ければ行き過ぎずに着く", () => {
  let max = -Infinity;
  for (let t = 0; t <= 1.5; t += 0.01) {
    max = Math.max(max, springAt(t, 0, 100, 0, { response: 0.4, damping: 1 }).value);
  }
  assert.ok(max <= 100 + 1e-9);
  assert.ok(Math.abs(springAt(1.5, 0, 100, 0, { response: 0.4 }).value - 100) < 0.5);
});

test("勢いが速いほど早く進む", () => {
  const slow = springAt(0.05, 0, 300, 0, { response: 0.4 });
  const fast = springAt(0.05, 0, 300, 2000, { response: 0.4 });
  assert.ok(fast.value > slow.value + 30);
});

test("指の速さは直近の平均で、止めてから離すと 0", () => {
  const tracker = createVelocityTracker();
  tracker.add(0, 0);
  tracker.add(10, 16);
  tracker.add(20, 32);
  tracker.add(30, 48);
  assert.ok(Math.abs(tracker.velocity(50) - 625) < 1);
  // 最後に動いてから 100ms たって離した
  assert.equal(tracker.velocity(148), 0);
  // 古い動きは捨てる (直近 80ms)
  tracker.reset();
  tracker.add(0, 0);
  tracker.add(500, 10);
  tracker.add(500, 200);
  tracker.add(520, 216);
  assert.ok(tracker.velocity(220) < 2000);
});
