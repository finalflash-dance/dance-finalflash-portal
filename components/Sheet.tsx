"use client";

import { useCallback, useEffect, useId, useRef } from "react";

import { createVelocityTracker, runSpring, type SpringHandle } from "@/lib/spring";

/**
 * 下から出る窓 (SPEC §12 / §6.7.8 / v1.30)
 *
 * 申請シート・出欠管理と同じ形を、新しく作る窓で使い回すための部品。
 * 背景を押す・Esc・右上の × のどれでも閉じられる。
 *
 * 既存の窓 (ClaimSheet / AttendanceSheet / BoardMessages) はそれぞれ事情
 * (キーボードへの追従など) を抱えているので、ここへは寄せていない。
 *
 * **閉じる動きと、下へ払って閉じる (v1.75)。** 以前は開くときだけ動き、閉じると
 * 一瞬で消えていた。いまは背景・Esc・× で閉じると下へ滑って消え、背景も薄れて
 * から onClose を呼ぶ。上のつまみと見出しの所を指で下へ引くと窓が付いてきて、
 * 離したときの勢いか距離で閉じるか戻るかを決める (勢いはそのまま引き継ぐ)。
 * 中のボタン (保存など) で閉じるときは、呼んだ側がすぐ消すので動かない。
 */
export function Sheet({
  title,
  onClose,
  children,
  footer,
  layerClassName = "z-50",
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** 一番下に固定して置くボタン (スクロールしても見える) */
  footer?: React.ReactNode;
  /** 重なりの順。確認の窓 (ConfirmHost) は他の窓より上に出す */
  layerClassName?: string;
  /** 表や比べる窓は広くする (PC では最大 2xl) */
  wide?: boolean;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const spring = useRef<SpringHandle | null>(null);
  const closing = useRef(false);
  const drag = useRef<{ id: number; y: number; base: number } | null>(null);
  const tracker = useRef(createVelocityTracker());
  const offset = useRef(0);

  /** 窓を下へ y px ずらす。背景はずれた分だけ薄くする */
  const place = useCallback((y: number) => {
    offset.current = y;
    const el = panel.current;
    if (!el) return;
    el.style.transform = y === 0 ? "" : `translate3d(0, ${y}px, 0)`;
    const height = el.offsetHeight || 1;
    if (backdrop.current) {
      backdrop.current.style.opacity = y <= 0 ? "" : String(Math.max(0, 1 - y / height));
    }
  }, []);

  /** 窓の下端が画面の外へ出きる距離 */
  const outside = useCallback(() => {
    const el = panel.current;
    if (!el) return 0;
    return window.innerHeight - el.getBoundingClientRect().top + offset.current + 8;
  }, []);

  /** 下へ滑らせて消してから閉じる。勢い (px/秒) があれば引き継ぐ */
  const close = useCallback(
    (velocity = 0) => {
      if (closing.current) return;
      closing.current = true;
      spring.current?.stop();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !panel.current) {
        onCloseRef.current();
        return;
      }
      // 開く動きの途中でも、いまの位置から続ける
      panel.current.style.animation = "none";
      spring.current = runSpring({
        from: offset.current,
        to: outside(),
        velocity: Math.max(velocity, 0),
        options: { response: 0.32, damping: 1 },
        // 画面の外に出きったら待たずに閉じる
        onUpdate: (y) => {
          place(y);
          return y >= outside() - 8;
        },
        onDone: () => onCloseRef.current(),
      });
    },
    [outside, place],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  useEffect(
    () => () => {
      spring.current?.stop();
    },
    [],
  );

  function onDragStart(event: React.PointerEvent) {
    if (event.pointerType === "mouse" || !event.isPrimary || closing.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    spring.current?.stop();
    spring.current = null;
    drag.current = { id: event.pointerId, y: event.clientY, base: offset.current };
    tracker.current.reset();
    tracker.current.add(offset.current, event.timeStamp);
  }

  function onDragMove(event: React.PointerEvent) {
    const from = drag.current;
    if (!from || event.pointerId !== from.id) return;
    const raw = from.base + event.clientY - from.y;
    if (Math.abs(event.clientY - from.y) > 4 && panel.current) {
      panel.current.style.animation = "none";
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    }
    // 上へは少しだけ伸びる (引っぱりすぎると重くなる)
    const y = raw >= 0 ? raw : -Math.sqrt(-raw) * 2;
    tracker.current.add(y, event.timeStamp);
    place(y);
  }

  function onDragEnd(event: React.PointerEvent) {
    const from = drag.current;
    if (!from || event.pointerId !== from.id) return;
    drag.current = null;
    const y = offset.current;
    const velocity = tracker.current.velocity(event.timeStamp);
    const height = panel.current?.offsetHeight || 1;
    const projected = y + velocity * 0.2;
    if (event.type !== "pointercancel" && (projected > height * 0.4 || velocity > 900)) {
      close(velocity);
      return;
    }
    if (y === 0) return;
    spring.current = runSpring({
      from: y,
      to: 0,
      velocity,
      options: { response: 0.36, damping: 1 },
      onUpdate: (value) => place(value),
    });
  }

  const dragHandlers = {
    onPointerDown: onDragStart,
    onPointerMove: onDragMove,
    onPointerUp: onDragEnd,
    onPointerCancel: onDragEnd,
  };

  return (
    <div
      className={`fixed inset-0 ${layerClassName} flex items-end justify-center sm:items-center`}
    >
      <div ref={backdrop} aria-hidden className="backdrop-in absolute inset-0 bg-black/40" />
      <button
        type="button"
        aria-label="閉じる"
        onClick={() => close()}
        className="absolute inset-0 cursor-default"
        data-no-press
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`sheet-in safe-bottom relative z-10 flex max-h-[90dvh] w-full flex-col rounded-t-[22px] bg-[var(--background)] sm:rounded-[22px] ${wide ? "max-w-2xl" : "max-w-md"}`}
      >
        {/* つまみと見出しの所を下へ引くと閉じる (v1.75)。縦のスクロールに取られないよう touch-action を切る */}
        <div {...dragHandlers} style={{ touchAction: "none" }} className="shrink-0">
        {/* つまみ。下から出る窓であることを形で示す (iOS と同じ) */}
        <span
          aria-hidden
          className="mx-auto mt-2 block h-1 w-9 shrink-0 rounded-full bg-[var(--border)] sm:hidden"
        />
        <header className="flex shrink-0 items-center justify-between gap-2 px-5 pb-2 pt-3">
          <h2 id={titleId} className="text-[17px] font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={() => close()}
            aria-label="閉じる"
            className="glass glass-press grid h-8 w-8 place-items-center rounded-full text-[var(--muted)]"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden>
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer ? (
          <div className="shrink-0 border-t border-[var(--separator)] px-5 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
