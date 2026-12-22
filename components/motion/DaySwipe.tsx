"use client";

import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";

import { createVelocityTracker, runSpring, type SpringHandle } from "@/lib/spring";

/**
 * その日の予定を左右に滑らせて、前後の日へ移る (SPEC.md §12「動き」/ v1.39 / v1.75)
 *
 * iPhone のカレンダーの日表示と同じく、**指に付いて動き**、離したときに
 * 幅の4分の1を越えているか速く弾いていれば送り出して日を変える。
 * 足りなければ元へ戻る。
 *
 * **離したあとは指の勢いのまま動く (v1.75)。** 以前は離した瞬間から決まった
 * 長さ (0.12秒・0.3秒) の CSS の動きに切り替わり、速く弾いても遅く離しても
 * 同じ速さだった。いまはばね (lib/spring.ts) に離した瞬間の
 * 位置と速さを渡し、
 *   - 送り出すときは、出ていく日と入ってくる日を1本の動きとしてつなぐ。
 *     半分まで出たところで中身を次の日に入れ替え、反対側から同じ勢いのまま入れる
 *   - 戻すときも、逆向きの勢いがあればそれを受けて戻る
 *   - 動いている途中で触れたら、その位置で止めて掴み直せる
 *
 * - 縦のスクロールが先に始まったら、横には動かさない (touch-action: pan-y)
 * - 横にスクロールする表 (`.h-scroll`) や `[data-no-swipe]` の中では効かせない
 * - この中ではタブの横スワイプ (SwipeTabs) も効かせない (`data-no-swipe`)
 * - 「視差効果を減らす」なら指には付けず、離したときに日だけ変える
 */
export function DaySwipe({
  onSwipe,
  children,
}: {
  /** next = 翌日 (左へ滑らせた), prev = 前日 */
  onSwipe: (direction: "next" | "prev") => void;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const onSwipeRef = useRef(onSwipe);
  onSwipeRef.current = onSwipe;

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const el: HTMLDivElement = node;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

    /** 横に動いたと決めるまでの距離。小さいと縦スクロールの揺れで動く */
    const DECIDE_PX = 8;
    /** 送り出す・入ってくるときに動く距離 (幅に対する割合)。出きる前に薄くして入れ替える */
    const TRAVEL = 0.84;

    let start: { x: number; y: number; id: number } | null = null;
    let dragging = false;
    /** 触れた時点での位置 (動いている途中で掴んだときは 0 でない) */
    let base = 0;
    /** いま見えている位置 */
    let shown = 0;
    let frame = 0;
    let spring: SpringHandle | null = null;
    const tracker = createVelocityTracker();

    /** 位置に合わせて薄くする。出きる手前だけ薄くし、指で引いている間はほぼ濃いまま */
    const render = (x: number) => {
      shown = x;
      const width = el.clientWidth || 1;
      const fade = Math.min(1, Math.max(0, (Math.abs(x) - 0.3 * width) / (0.12 * width)));
      el.style.transition = "none";
      el.style.opacity = fade > 0 ? String(1 - 0.85 * fade) : "";
      el.style.transform = x === 0 ? "" : `translate3d(${x}px, 0, 0)`;
    };

    /** 動いている途中なら止めて、いまの位置と速さを返す */
    const grab = () => {
      if (!spring) return null;
      const state = spring.stop();
      spring = null;
      return state;
    };

    /** 位置 from から 0 へ戻す */
    const settle = (from: number, velocity: number) => {
      if (from === 0 && velocity === 0) {
        render(0);
        return;
      }
      spring = runSpring({
        from,
        to: 0,
        velocity,
        options: { response: 0.36, damping: 1 },
        onUpdate: (x) => render(x),
        onDone: () => {
          spring = null;
          render(0);
        },
      });
    };

    /** 位置 from から勢い velocity のまま送り出し、反対側から次の日を入れる */
    const send = (from: number, velocity: number, direction: "next" | "prev") => {
      const width = el.clientWidth || 1;
      const travel = (direction === "next" ? -1 : 1) * width * TRAVEL;
      const state = { swapped: false };
      spring = runSpring({
        from,
        to: travel,
        velocity,
        options: { response: 0.4, damping: 1 },
        onUpdate: (p) => {
          if (!state.swapped && Math.abs(p) >= Math.abs(travel) / 2) {
            state.swapped = true;
            // 新しい日を描き終えてから位置を反対側へ移す (古い日が反対側に一瞬出ないように)
            flushSync(() => onSwipeRef.current(direction));
          }
          render(state.swapped ? p - travel : p);
        },
        onDone: () => {
          spring = null;
          if (!state.swapped) flushSync(() => onSwipeRef.current(direction));
          render(0);
        },
      });
    };

    function onDown(event: PointerEvent) {
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      const target = event.target as Element | null;
      if (target?.closest(".h-scroll, [data-no-swipe]:not([data-day-swipe])")) return;
      // 動いている途中なら、その場で止めて掴む
      const caught = grab();
      base = caught ? shown : 0;
      start = { x: event.clientX, y: event.clientY, id: event.pointerId };
      tracker.reset();
      tracker.add(base, event.timeStamp);
      // 掴み直したときは、縦か横かを決める前から指に付ける (iOS と同じ)
      dragging = caught !== null && base !== 0;
      if (dragging) el.setPointerCapture?.(event.pointerId);
    }

    function onMove(event: PointerEvent) {
      if (!start || event.pointerId !== start.id) return;
      const mx = event.clientX - start.x;
      const my = event.clientY - start.y;
      if (!dragging) {
        if (Math.abs(mx) < DECIDE_PX && Math.abs(my) < DECIDE_PX) return;
        // 縦が先に勝ったら、このタッチでは横に動かさない
        if (Math.abs(my) >= Math.abs(mx)) {
          start = null;
          if (base !== 0) settle(base, 0);
          return;
        }
        dragging = true;
        el.setPointerCapture?.(event.pointerId);
      }
      const x = base + mx;
      tracker.add(x, event.timeStamp);
      if (reduced.matches) {
        shown = x;
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => render(x));
    }

    function finish(event: PointerEvent, cancelled: boolean) {
      if (!start || event.pointerId !== start.id) return;
      start = null;
      cancelAnimationFrame(frame);
      if (!dragging) {
        // 動いている途中に触れて、そのまま離した
        if (base !== 0) settle(base, 0);
        return;
      }
      dragging = false;

      const width = el.clientWidth || 1;
      const x = shown;
      const velocity = tracker.velocity(event.timeStamp);
      // 離したあと勢いで進む先を見込んで決める (速く弾けば短くても移る)
      const projected = x + velocity * 0.2;
      const go = !cancelled && Math.abs(projected) > width / 4;
      if (!go) {
        if (reduced.matches) {
          render(0);
          return;
        }
        settle(x, velocity);
        return;
      }
      const direction = projected < 0 ? "next" : "prev";
      if (reduced.matches) {
        render(0);
        onSwipeRef.current(direction);
        return;
      }
      send(x, velocity, direction);
    }

    const onUp = (event: PointerEvent) => finish(event, false);
    const onCancel = (event: PointerEvent) => finish(event, true);

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onCancel);
    return () => {
      cancelAnimationFrame(frame);
      spring?.stop();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onCancel);
    };
  }, []);

  return (
    <div
      ref={box}
      // 横は自前で受け、縦のスクロールはブラウザに任せる。
      // will-change は付けない (中の固定表示の窓の基準がこの箱にずれる)
      style={{ touchAction: "pan-y" }}
      data-no-swipe
      data-day-swipe
    >
      {children}
    </div>
  );
}
