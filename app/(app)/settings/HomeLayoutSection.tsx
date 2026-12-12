"use client";

import { useEffect, useRef, useState } from "react";

import { SettingsGroup } from "@/components/SettingsGroup";
import { Switch } from "@/components/ui";
import {
  DEFAULT_HOME_LAYOUT,
  HOME_SECTION_LABELS,
  REQUIRED_SECTIONS,
  readHomeLayout,
  resetHomeLayout,
  storeHomeLayout,
  type HomeLayout,
} from "@/lib/home-layout";

type SectionKey = HomeLayout["order"][number];

/** 長押しと見なすまでの時間。これより前に指が動いたら、画面のスクロールとして扱う */
const LONG_PRESS_MS = 300;
const MOVE_TOLERANCE_PX = 8;

/**
 * ホームの並び (SPEC §6.7.13 / v1.31.6 / v1.68)
 *
 * 行を**長押ししてから上下に動かす**と並べ替えられる (v1.68。Haru「長押ししながら上下を
 * 入れ替えられるようにしよう」)。押してすぐ動かしたときは画面のスクロールにするので、
 * 縦に滑らせる指と取り合いにならない (v1.31.6 で ↑↓ にした理由はこれで解ける)。
 * キーボードでは左のつまみに移って ↑↓ キーで動かす。スイッチで出す/出さないを選ぶ。
 *
 * 端末に保存する。初期値はマウント後に読む (サーバーは localStorage を見られない)。
 */
export function HomeLayoutSection({ showStaff = false }: { showStaff?: boolean }) {
  const [layout, setLayout] = useState<HomeLayout | null>(null);
  const [dragKey, setDragKey] = useState<SectionKey | null>(null);
  const [offset, setOffset] = useState(0);
  const listRef = useRef<HTMLOListElement>(null);
  const rowRefs = useRef(new Map<SectionKey, HTMLLIElement>());
  const press = useRef<{
    key: SectionKey;
    pointerId: number;
    x: number;
    y: number;
    timer: number;
    dragging: boolean;
    element: HTMLLIElement;
  } | null>(null);

  // 指の動きは描画より速く届くので、並べ替えは最新の並びを ref から読む
  const layoutRef = useRef<HomeLayout | null>(null);

  useEffect(() => {
    const initial = readHomeLayout();
    layoutRef.current = initial;
    setLayout(initial);
  }, []);

  const ready = layout !== null;

  // 持ち上げている間は、指の動きで画面がスクロールしないようにする
  // (React の onTouchMove は passive なので preventDefault が効かない)
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const block = (event: TouchEvent) => {
      if (press.current?.dragging) event.preventDefault();
    };
    list.addEventListener("touchmove", block, { passive: false });
    return () => list.removeEventListener("touchmove", block);
  }, [ready]);

  if (!layout) return null;

  const visibleOrder = layout.order.filter((key) => key !== "staff" || showStaff);

  function save(next: HomeLayout) {
    layoutRef.current = next;
    setLayout(next);
    storeHomeLayout(next);
  }

  /** key を見えている並びの中で1つ上 (-1) か下 (+1) と入れ替える。入れ替えられたら相手を返す */
  function moveKey(key: SectionKey, delta: -1 | 1): SectionKey | null {
    const current = layoutRef.current ?? layout!;
    const visible = current.order.filter((k) => k !== "staff" || showStaff);
    const index = visible.indexOf(key);
    const other = visible[index + delta];
    if (index < 0 || !other) return null;
    const order = [...current.order];
    const ia = order.indexOf(key);
    const ib = order.indexOf(other);
    order[ia] = other;
    order[ib] = key;
    save({ ...current, order });
    return other;
  }

  function endPress() {
    const current = press.current;
    if (!current) return;
    window.clearTimeout(current.timer);
    if (current.element.hasPointerCapture(current.pointerId)) {
      current.element.releasePointerCapture(current.pointerId);
    }
    press.current = null;
    setDragKey(null);
    setOffset(0);
  }

  function onPointerDown(event: React.PointerEvent<HTMLLIElement>, key: SectionKey) {
    if (event.button !== 0) return;
    // スイッチを押したときは並べ替えにしない
    if ((event.target as HTMLElement).closest("[data-no-drag]")) return;
    const element = event.currentTarget;
    const pointerId = event.pointerId;
    const timer = window.setTimeout(() => {
      if (!press.current) return;
      press.current.dragging = true;
      element.setPointerCapture(pointerId);
      setDragKey(key);
      setOffset(0);
    }, LONG_PRESS_MS);
    press.current = { key, pointerId, x: event.clientX, y: event.clientY, timer, dragging: false, element };
  }

  function onPointerMove(event: React.PointerEvent<HTMLLIElement>) {
    const current = press.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (!current.dragging) {
      // 長押しになる前に動いたらスクロールとして手放す
      if (
        Math.abs(event.clientX - current.x) > MOVE_TOLERANCE_PX ||
        Math.abs(event.clientY - current.y) > MOVE_TOLERANCE_PX
      ) {
        window.clearTimeout(current.timer);
        press.current = null;
      }
      return;
    }
    event.preventDefault();
    let dy = event.clientY - current.y;
    // 隣の行の高さの半分を越えたら入れ替える。基準の位置もその分ずらす
    const step = (delta: -1 | 1) => {
      const visible = (layoutRef.current ?? layout!).order.filter((k) => k !== "staff" || showStaff);
      const neighbor = visible[visible.indexOf(current.key) + delta];
      return neighbor ? (rowRefs.current.get(neighbor)?.offsetHeight ?? 0) : 0;
    };
    const down = step(1);
    const up = step(-1);
    if (down && dy > down / 2 && moveKey(current.key, 1)) {
      current.y += down;
      dy -= down;
    } else if (up && dy < -up / 2 && moveKey(current.key, -1)) {
      current.y -= up;
      dy += up;
    }
    setOffset(dy);
  }

  return (
    <SettingsGroup
      title="ホームの並び"
      icon="layout"
      summary={
        layout.hidden.length === 0 && layout.order.join() === DEFAULT_HOME_LAYOUT.order.join()
          ? "いつもの順"
          : `${HOME_SECTION_LABELS[visibleOrder[0]].split("・")[0]}が一番上`
      }
      hint="行を長押しして上下に動かすと並べ替えられます。使わない欄はオフにすると隠れます。この端末だけの設定です。"
    >
      <ol
        ref={listRef}
        className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--cell)]"
      >
        {visibleOrder.map((key) => {
          const required = REQUIRED_SECTIONS.includes(key);
          const shown = !layout.hidden.includes(key);
          const lifted = dragKey === key;
          return (
            <li
              key={key}
              ref={(element) => {
                if (element) rowRefs.current.set(key, element);
                else rowRefs.current.delete(key);
              }}
              onPointerDown={(event) => onPointerDown(event, key)}
              onPointerMove={onPointerMove}
              onPointerUp={endPress}
              onPointerCancel={endPress}
              onContextMenu={(event) => event.preventDefault()}
              style={lifted ? { transform: `translateY(${offset}px)` } : undefined}
              className={`relative flex select-none items-center gap-2 py-1 pl-1 pr-2 [-webkit-touch-callout:none] ${
                lifted
                  ? "z-10 scale-[1.02] rounded-xl bg-[var(--cell)] shadow-lg"
                  : "transition-transform"
              }`}
            >
              {/* つまみ。長押しで持ち上がる目印で、キーボードでは ↑↓ で動かす */}
              <button
                type="button"
                aria-label={`${HOME_SECTION_LABELS[key]}を動かす`}
                onKeyDown={(event) => {
                  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                    event.preventDefault();
                    moveKey(key, event.key === "ArrowUp" ? -1 : 1);
                  }
                }}
                className={`flex h-11 w-9 shrink-0 cursor-grab items-center justify-center ${lifted ? "text-[var(--tint)]" : "text-[var(--muted)]"}`}
              >
                <svg viewBox="0 0 16 12" width="16" height="12" aria-hidden>
                  <path
                    d="M1 1h14M1 6h14M1 11h14"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
              <span
                className={`min-w-0 flex-1 text-[15px] leading-snug ${shown ? "" : "text-[var(--muted)]"}`}
              >
                {HOME_SECTION_LABELS[key]}
              </span>
              {required ? (
                <span className="shrink-0 text-[13px] text-[var(--muted)]">常に表示</span>
              ) : (
                <span data-no-drag className="shrink-0">
                  <Switch
                    checked={shown}
                    label={`${HOME_SECTION_LABELS[key]}を表示`}
                    onChange={(checked) =>
                      save({
                        ...layout,
                        hidden: checked
                          ? layout.hidden.filter((h) => h !== key)
                          : [...layout.hidden, key],
                      })
                    }
                  />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        onClick={() => {
          resetHomeLayout();
          const initial = readHomeLayout();
          layoutRef.current = initial;
          setLayout(initial);
        }}
        className="text-[15px] text-[var(--tint)]"
      >
        最初の並びに戻す
      </button>
    </SettingsGroup>
  );
}

