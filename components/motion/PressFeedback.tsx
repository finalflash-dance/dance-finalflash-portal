"use client";

import { useEffect } from "react";

/**
 * 押したときの手応え (SPEC.md §12「動き」/ v1.75)
 *
 * **ボタンは押した瞬間に少し縮み、離すとばねで戻る。** 以前は多くのボタンが
 * `active:opacity-70` (薄くなるだけ) で、しかも iPhone の Safari では
 * `:active` がタッチでほとんど出ず、短く叩くと何も起きないように見えた。
 *
 * ボタンを1つずつ直すと書き忘れが出るので、ここで画面全体を1か所で受ける:
 *   - 押した所に一番近い押せるもの (button・リンク・role="button" など) を縮める
 *   - 縮み方は大きさで変える。小さい丸ボタンははっきり、横いっぱいのボタンや
 *     カードは控えめに (同じ割合だと大きいものほど大きく動いて見える)
 *   - 一覧の行 (`active:bg-*` を持つもの) は縮めず、iOS の設定と同じく地を沈ませる
 *   - 短く叩いても縮みきるまでは見せてから戻す (見えないほど短いと押せたか分からない)
 *   - 指が動いたら (スクロール・スワイプ) その場で戻す
 *   - 縮める動きは Web Animations で `scale` だけを動かす。各ボタンの
 *     `transition` や `transform` には触らないので、元の見た目とぶつからない
 *   - 「視差効果を減らす」なら縮めない (行の地の色だけ変える)
 *
 * `data-no-press` を付けた要素とその中では何もしない。
 */

const PRESSABLE =
  'button, a[href], [role="button"], [role="radio"], [role="tab"], [role="switch"], [role="menuitem"], [role="option"], summary';

/** 押したと決めたあと、指がこれだけ動いたら押すのをやめたとみなす */
const MOVE_CANCEL_PX = 10;
/** 縮みきるまでの長さ。短く叩いてもここまでは見せる */
const PRESS_MS = 90;
/** 離してから戻る長さ (--ease-spring の形でほぼ跳ねずに戻る) */
const RELEASE_MS = 420;

type Press = {
  el: HTMLElement;
  pointerId: number;
  x: number;
  y: number;
  at: number;
  animation: Animation | null;
  scale: number;
};

function isDisabled(el: HTMLElement) {
  return (
    (el as HTMLButtonElement).disabled === true ||
    el.getAttribute("aria-disabled") === "true" ||
    el.closest("fieldset:disabled") != null
  );
}

/** 大きさに応じた縮み方。長い辺が 8px ほど縮むくらい (0.92〜0.98) */
function scaleFor(el: HTMLElement) {
  if (el.classList.contains("glass-press")) return 0.92;
  const rect = el.getBoundingClientRect();
  const longest = Math.max(rect.width, rect.height, 1);
  return 1 - Math.min(0.08, Math.max(0.02, 8 / longest));
}

/** 一覧の行のように、縮めずに地を沈ませるもの */
function isRow(el: HTMLElement) {
  return typeof el.className === "string" && el.className.includes("active:bg-");
}

export function PressFeedback() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let press: Press | null = null;
    /** ここで付けた動き (ボタンごと)。他の CSS の動きには触らない */
    const ours = new WeakMap<HTMLElement, Animation>();
    let releaseEasing: string | null = null;

    const springEasing = () => {
      if (releaseEasing) return releaseEasing;
      const value = getComputedStyle(document.documentElement)
        .getPropertyValue("--ease-spring")
        .trim();
      // linear() を Web Animations が受け付けない端末 (古い iOS) では近い曲線にする
      let ok = false;
      if (value) {
        try {
          document.createElement("div").animate([{ opacity: 1 }, { opacity: 1 }], {
            duration: 1,
            easing: value,
          });
          ok = true;
        } catch {}
      }
      releaseEasing = ok ? value : "cubic-bezier(0.25, 1, 0.5, 1)";
      return releaseEasing;
    };

    function release(current: Press) {
      if (press === current) press = null;
      const { el, scale, animation } = current;
      if (el.dataset.pressed === "row") {
        delete el.dataset.pressed;
        return;
      }
      delete el.dataset.pressed;
      if (!animation) return;
      // 縮みきる前に離されたら、縮みきるのを待ってから戻す
      const wait = Math.max(0, PRESS_MS - (performance.now() - current.at));
      window.setTimeout(() => {
        // 待つ間にまた押されていたら、その押した動きに任せる
        if (press?.el === el) return;
        const back = el.animate([{ scale: String(scale) }, { scale: "1" }], {
          duration: RELEASE_MS,
          easing: springEasing(),
        });
        animation.cancel();
        ours.set(el, back);
        back.onfinish = () => {
          back.cancel();
          if (ours.get(el) === back) ours.delete(el);
        };
      }, wait);
    }

    function onDown(event: PointerEvent) {
      if (!event.isPrimary || event.button > 0) return;
      const target = event.target as Element | null;
      const el = target?.closest<HTMLElement>(PRESSABLE);
      if (!el || isDisabled(el) || el.closest("[data-no-press]")) return;
      if (press) release(press);

      const current: Press = {
        el,
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        at: performance.now(),
        animation: null,
        scale: 1,
      };
      press = current;

      if (isRow(el)) {
        el.dataset.pressed = "row";
        return;
      }
      if (reduced.matches) return;
      el.dataset.pressed = "scale";
      current.scale = scaleFor(el);
      // 前の戻る動きが残っていれば、その途中の大きさから縮める
      const from = getComputedStyle(el).scale;
      ours.get(el)?.cancel();
      current.animation = el.animate(
        [{ scale: from && from !== "none" ? from : "1" }, { scale: String(current.scale) }],
        { duration: PRESS_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" },
      );
      ours.set(el, current.animation);
    }

    function onMove(event: PointerEvent) {
      if (!press || event.pointerId !== press.pointerId) return;
      if (
        Math.abs(event.clientX - press.x) > MOVE_CANCEL_PX ||
        Math.abs(event.clientY - press.y) > MOVE_CANCEL_PX
      ) {
        release(press);
      }
    }

    function onEnd(event: PointerEvent) {
      if (!press || event.pointerId !== press.pointerId) return;
      release(press);
    }

    function onScroll() {
      if (press) release(press);
    }

    // iPhone の Safari は、タッチを受ける処理がどこにも無いと :active を出さない
    const noop = () => {};
    document.addEventListener("touchstart", noop, { passive: true });
    document.addEventListener("pointerdown", onDown, { capture: true, passive: true });
    document.addEventListener("pointermove", onMove, { capture: true, passive: true });
    document.addEventListener("pointerup", onEnd, { capture: true, passive: true });
    document.addEventListener("pointercancel", onEnd, { capture: true, passive: true });
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      if (press) release(press);
      document.removeEventListener("touchstart", noop);
      document.removeEventListener("pointerdown", onDown, { capture: true });
      document.removeEventListener("pointermove", onMove, { capture: true });
      document.removeEventListener("pointerup", onEnd, { capture: true });
      document.removeEventListener("pointercancel", onEnd, { capture: true });
      window.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, []);

  return null;
}
