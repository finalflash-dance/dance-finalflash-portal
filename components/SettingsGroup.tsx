"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * 設定の1枚のカード (SPEC §6.4.1 / v1.31.9 → v1.31.11)。
 *
 * **カードを2列に並べ、押すとカードが画面いっぱいに広がって開く** (v1.31.12)。
 * 左上の「‹」で元のカードへ縮んで閉じる。カードの位置から広げるので、
 * どのカードを開いたのか・どこへ戻るのかが目で追える (v1.31.11 は下から出る窓だった)。
 * v1.31.9 の「閉じた行を押すと開く」形は、開いたブロックが下を押し下げて
 * 位置が動き、見づらかった。カードには絵・見出し・今の値 (「POP」「オン」など) を出し、
 * 開かなくても状態が分かるようにする。
 *
 * 説明の文は `hint` に渡すと、窓の上の ? を押したときだけ出る。
 */
export type SettingsIcon = "account" | "genre" | "calendar" | "bell" | "layout" | "theme" | "key" | "passkey" | "crown";

export function SettingsGroup({
  title,
  summary,
  hint,
  icon,
  tour,
  anchor,
  children,
}: {
  title: string;
  /** カードに出す今の値 */
  summary?: React.ReactNode;
  hint?: React.ReactNode;
  icon: SettingsIcon;
  /** 初回ツアーの目印 (data-tour) */
  tour?: string;
  /** URL の #… がこれと同じなら、開いた状態で始める (例: #passkeys) */
  anchor?: string;
  children: React.ReactNode;
}) {
  /** closed → opening (カードの位置) → open (全画面) → closing (カードへ戻る) */
  const [phase, setPhase] = useState<"closed" | "opening" | "open" | "closing">("closed");
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [showHint, setShowHint] = useState(false);
  const cardRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  function open() {
    if (!cardRef.current) return;
    setRect(cardRef.current.getBoundingClientRect());
    setPhase("opening");
  }
  function close() {
    // 開いている間にスクロールで位置が変わることは無いが、念のため測り直す
    if (cardRef.current) setRect(cardRef.current.getBoundingClientRect());
    setPhase("closing");
  }

  // #passkeys などで来たときは開いておく
  useEffect(() => {
    if (!anchor || window.location.hash !== `#${anchor}`) return;
    const id = requestAnimationFrame(() => open());
    return () => cancelAnimationFrame(id);
    // 最初の1回だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // opening の1コマ目はカードの位置で描き、次のコマで全画面へ伸ばす (CSS の transition)
  useLayoutEffect(() => {
    if (phase !== "opening") return;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setPhase("open")));
    return () => cancelAnimationFrame(id);
  }, [phase]);

  useEffect(() => {
    if (phase !== "closing") return;
    const timer = window.setTimeout(() => {
      setPhase("closed");
      setShowHint(false);
    }, DURATION);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Esc でも閉じる (v1.32.7。下から出る窓と同じ)。確認の窓が上に出ているときは
  // そちらが先に閉じるので、ここでは閉じない
  useEffect(() => {
    if (phase !== "open") return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // 自分以外の窓 (確認・出欠など) が開いていたら、そちらに任せる
      const panel = panelRef.current;
      const others = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter(
        (el) => el !== panel,
      );
      if (others.length > 0) return;
      close();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  // 開いている間は後ろの画面を動かさない
  useEffect(() => {
    if (phase === "closed") return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [phase]);

  const expanded = phase === "open";
  // **枠の大きさは動かさず、切り抜き (clip-path) だけを動かす** (v1.50)。
  // 以前は top・left・width・height をバネで動かしていて、毎コマ組み直しが走り重かった
  // v1.67: 開いた形は上を少し空けた下からの窓 (Figma B3b)。後ろの設定が上に少し見える
  const clip =
    expanded || !rect
      ? `inset(${SHEET_TOP}px 0px 0px 0px round 22px 22px 0px 0px)`
      : `inset(${rect.top}px ${window.innerWidth - rect.right}px ${window.innerHeight - rect.bottom}px ${rect.left}px round 16px)`;

  return (
    <>
      <button
        ref={cardRef}
        type="button"
        onClick={open}
        data-tour={tour}
        id={anchor}
        className={`relative flex min-h-[96px] flex-col items-start gap-2 rounded-[20px] bg-[var(--cell)] p-4 text-left active:scale-[0.97] transition-transform ${
          phase === "closed" ? "" : "invisible"
        }`}
      >
        <CardFace icon={icon} title={title} summary={summary} />
      </button>

      {phase !== "closed" ? (
        <div
          aria-hidden
          onClick={close}
          className="fixed inset-0 z-[69] bg-black/30"
          style={{ opacity: expanded ? 1 : 0, transition: `opacity ${DURATION}ms linear` }}
        />
      ) : null}

      {phase !== "closed" ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-no-swipe
          className="fixed inset-0 z-[70] bg-[var(--background)]"
          style={{
            clipPath: clip,
            transition: `clip-path ${DURATION}ms var(--ease-out-quick)`,
            willChange: "clip-path",
          }}
        >
          {/* 広がり始めはカードの見た目。すぐに消して中身を見せる */}
          {rect ? (
            <div
              className="absolute flex flex-col items-start gap-2 bg-[var(--cell)] p-4"
              style={{
                top: rect.top,
                left: rect.left,
                width: rect.width,
                height: rect.height,
                opacity: expanded ? 0 : 1,
                transition: `opacity ${DURATION / 2}ms linear`,
                pointerEvents: "none",
              }}
            >
              <CardFace icon={icon} title={title} summary={summary} />
            </div>
          ) : null}
          {/*
            中身は**最初から画面いっぱいの大きさで組む** (v1.33.1)。広がっていく枠
            (overflow-hidden) が切り抜いて見せるだけなので、広がる途中で文字の
            折り返しが変わらない。枠の幅に合わせて組むと、幅が変わるたびに
            改行の位置が動いて読みにくかった
          */}
          <div
            className="absolute left-0 flex w-screen flex-col"
            style={{
              top: SHEET_TOP,
              height: `calc(100dvh - ${SHEET_TOP}px)`,
              opacity: expanded ? 1 : 0,
              transition: `opacity ${DURATION / 2}ms linear`,
            }}
          >
            <span aria-hidden className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-[var(--separator)]" />
            {/* Figma B3b: 左に閉じる、真ん中に見出し */}
            <header className="relative flex shrink-0 items-center justify-center px-4 pb-2 pt-1">
              <button
                type="button"
                onClick={close}
                aria-label="閉じる"
                className="glass glass-press absolute left-4 top-1 grid h-11 w-11 place-items-center rounded-full text-[var(--foreground)]"
              >
                <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
              </button>
              <h2 className="flex h-11 max-w-[60%] items-center truncate text-[17px] font-bold">{title}</h2>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(env(safe-area-inset-bottom),24px)] pt-2">
              <div className="mx-auto max-w-2xl space-y-4">
                {hint ? (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowHint((value) => !value)}
                      aria-expanded={showHint}
                      className="-ml-1 flex h-11 items-center gap-2 px-1 text-[15px] text-[var(--tint)]"
                    >
                      <span
                        aria-hidden
                        className={`grid h-6 w-6 place-items-center rounded-full text-[13px] font-bold ${
                          showHint ? "bg-[var(--tint-solid)] text-white" : "bg-[var(--fill)]"
                        }`}
                      >
                        ?
                      </span>
                      この設定について
                    </button>
                    {showHint ? <HintBox>{hint}</HintBox> : null}
                  </div>
                ) : null}
                {phase === "open" || phase === "closing" ? children : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** 開いた窓の上の空き (px)。後ろの画面が少し見える (Figma B3b) */
const SHEET_TOP = 52;

/** 開閉の長さ (ms)。軽く感じるよう短めにし、行き過ぎて戻る動きはつけない (v1.50) */
const DURATION = 280;

function CardFace({
  icon,
  title,
  summary,
}: {
  icon: SettingsIcon;
  title: string;
  summary?: React.ReactNode;
}) {
  // Figma B3: 青い線の絵 (地なし)・右上に › ・見出し・今の値
  return (
    <>
      <span className="flex w-full items-start justify-between text-[var(--tint)]">
        <Icon name={icon} />
        <svg viewBox="0 0 10 18" width="7" height="12" aria-hidden className="mt-0.5 text-[var(--muted)] opacity-60">
          <path d="M1.5 1.5L8.5 9l-7 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="w-full">
        <span className="block text-[16px] font-bold leading-snug">{title}</span>
        {summary ? (
          <span className="block truncate text-[13px] text-[var(--muted)]">{summary}</span>
        ) : null}
      </span>
    </>
  );
}

export function HintBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-[var(--fill)] px-3 py-2.5 text-[15px] leading-relaxed">
      {children}
    </div>
  );
}

function Icon({ name }: { name: SettingsIcon }) {
  const paths: Record<SettingsIcon, React.ReactNode> = {
    account: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>
    ),
    // 2ジャン・3ジャン (Figma B3: 入れ替えの矢印)
    genre: (
      <>
        <path d="M3 7h3.5c2 0 3.2 1 4.3 2.6l2.4 4.8C14.3 16 15.5 17 17.5 17H21" />
        <path d="M3 17h3.5c1.2 0 2.1-.4 2.9-1.2M14.6 8.2C15.4 7.4 16.3 7 17.5 7H21" />
        <path d="M18.5 4.5L21 7l-2.5 2.5M18.5 14.5L21 17l-2.5 2.5" />
      </>
    ),
    passkey: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5 1.3 0 2.5.3 3.5.9" />
        <circle cx="17.5" cy="14.5" r="2.5" />
        <path d="M17.5 17v4M17.5 19.5h1.6" />
      </>
    ),
    crown: (
      <>
        <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </>
    ),
    bell: (
      <>
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </>
    ),
    layout: (
      <>
        <rect x="3" y="3" width="18" height="7" rx="1.5" />
        <rect x="3" y="14" width="18" height="7" rx="1.5" />
      </>
    ),
    theme: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" />
      </>
    ),
    key: (
      <>
        <circle cx="7.5" cy="15.5" r="4.5" />
        <path d="M10.7 12.3L20 3M16 7l3 3M14 9l2 2" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {paths[name]}
    </svg>
  );
}
