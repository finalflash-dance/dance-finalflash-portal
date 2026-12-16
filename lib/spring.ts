/**
 * 指の勢いを引き継ぐばね (SPEC.md §12「動き」/ v1.75)
 *
 * CSS の transition は「何秒かけて」しか決められず、離した瞬間の指の速さを
 * 受け取れない。速く弾いても遅く離しても同じ速さで動くので、手を離したところで
 * 動きが一度止まったように見えていた。
 *
 * ここでは減衰するばねを式のまま解いて (毎フレームの足し算ではないので
 * 端末の速さで結果が変わらない)、**今の位置と今の速さから**目標へ向かわせる。
 * 途中で掴み直したら、その時点の位置と速さをそのまま次の動きへ渡せる。
 *
 * 単位: 位置は px、速さは px/秒。
 */

export type SpringOptions = {
  /** 揺れ1回ぶんの長さ (秒)。小さいほど速く着く。iOS の response と同じ意味 */
  response?: number;
  /** 減衰の割合。1 で行き過ぎずに止まる。1 未満で少し行き過ぎて戻る */
  damping?: number;
};

export type SpringHandle = {
  /** 止める。最後の位置と速さを返す (掴み直しに使う) */
  stop: () => { value: number; velocity: number };
};

/** 位置 from・速さ velocity から target へ向かうばねの、t 秒後の位置と速さ */
export function springAt(
  t: number,
  from: number,
  target: number,
  velocity: number,
  { response = 0.4, damping = 1 }: SpringOptions = {},
): { value: number; velocity: number } {
  const w0 = (2 * Math.PI) / response;
  const x0 = from - target;
  const v0 = velocity;
  if (damping < 1) {
    const wd = w0 * Math.sqrt(1 - damping * damping);
    const decay = Math.exp(-damping * w0 * t);
    const a = x0;
    const b = (v0 + damping * w0 * x0) / wd;
    const cos = Math.cos(wd * t);
    const sin = Math.sin(wd * t);
    const x = decay * (a * cos + b * sin);
    const v = decay * ((b * wd - damping * w0 * a) * cos - (a * wd + damping * w0 * b) * sin);
    return { value: target + x, velocity: v };
  }
  // 臨界減衰 (行き過ぎない)
  const decay = Math.exp(-w0 * t);
  const b = v0 + w0 * x0;
  const x = decay * (x0 + b * t);
  const v = decay * (b - w0 * (x0 + b * t));
  return { value: target + x, velocity: v };
}

/**
 * ばねで動かす。onUpdate に毎フレームの位置を渡し、止まりきったら onDone。
 * onUpdate が true を返したら、そこで打ち切って onDone を呼ぶ
 * (日のスワイプで、送り出しきった所で中身を入れ替えるときに使う)。
 */
export function runSpring({
  from,
  to,
  velocity = 0,
  options,
  onUpdate,
  onDone,
}: {
  from: number;
  to: number;
  velocity?: number;
  options?: SpringOptions;
  onUpdate: (value: number, velocity: number) => boolean | void;
  onDone?: () => void;
}): SpringHandle {
  let frame = 0;
  let startedAt: number | null = null;
  let current = { value: from, velocity };
  let stopped = false;

  const step = (now: number) => {
    if (stopped) return;
    if (startedAt === null) startedAt = now;
    const t = (now - startedAt) / 1000;
    current = springAt(t, from, to, velocity, options);
    const settled =
      Math.abs(current.value - to) < 0.5 && Math.abs(current.velocity) < 10;
    if (settled) current = { value: to, velocity: 0 };
    const cut = onUpdate(current.value, current.velocity) === true;
    // 長くても 2 秒で打ち切る (タブを裏にした間に止まらず残らないように)
    if (settled || cut || t > 2) {
      stopped = true;
      onDone?.();
      return;
    }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);

  return {
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      return current;
    },
  };
}

/**
 * 指の速さ (px/秒) を、直近の動きから求める。
 * 最後の2点だけだと揺れが大きく、離す直前に止めたのに弾いた扱いになる。
 * 直近 80ms ぶんの平均をとり、最後に動いてから 60ms 以上たっていれば 0。
 */
export function createVelocityTracker() {
  const samples: { x: number; t: number }[] = [];
  return {
    reset() {
      samples.length = 0;
    },
    add(x: number, t: number) {
      samples.push({ x, t });
      while (samples.length > 2 && t - samples[0].t > 80) samples.shift();
    },
    /** now は離した時刻 (event.timeStamp) */
    velocity(now: number): number {
      if (samples.length < 2) return 0;
      const last = samples[samples.length - 1];
      if (now - last.t > 60) return 0;
      const first = samples[0];
      const dt = last.t - first.t;
      if (dt <= 0) return 0;
      return ((last.x - first.x) / dt) * 1000;
    },
  };
}
